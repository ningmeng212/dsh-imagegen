/**
 * Host-persisted generated videos: MP4/WebM bytes live under
 * ~/.dsh/dsh-imagegen/videos/ and video-index.json keeps the metadata.
 * Framework-free (node:fs only) so the route layer can drive it directly.
 */

import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { VIDEO_API, type VideoEntry, type VideoEntryInput } from './protocol.ts'
import { imageDataRoot } from './image-storage-path.ts'

function videosDir(root: string): string { return path.join(root, 'videos') }
function indexFile(root: string): string { return path.join(root, 'video-index.json') }

interface StoredVideo {
  id: string
  createdAt: number
  prompt: string
  model: string
  size?: string
  seconds?: string
  channelId?: string
  channel?: string
  mime: string
  file: string
  durationMs?: number
  width?: number
  height?: number
  durationSeconds?: number
}

let pendingMutation: Promise<void> = Promise.resolve()

function mutateVideos<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingMutation.then(operation, operation)
  pendingMutation = next.then(() => undefined, () => undefined)
  return next
}

function extensionOf(mime: string): string {
  switch (mime.split(';')[0]!.trim().toLowerCase()) {
    case 'video/webm': return 'webm'
    case 'video/quicktime': return 'mov'
    case 'video/x-msvideo': return 'avi'
    case 'video/mpeg': return 'mpg'
    case 'video/mp4':
    default: return 'mp4'
  }
}

function mimeOfFile(file: string): string {
  const ext = path.extname(file).toLowerCase()
  switch (ext) {
    case '.webm': return 'video/webm'
    case '.mov': return 'video/quicktime'
    case '.avi': return 'video/x-msvideo'
    case '.mpg':
    case '.mpeg': return 'video/mpeg'
    default: return 'video/mp4'
  }
}

async function readIndex(root: string): Promise<StoredVideo[]> {
  try {
    const raw = await fs.readFile(indexFile(root), 'utf8')
    const parsed = JSON.parse(raw) as { videos?: unknown }
    if (!Array.isArray(parsed.videos)) return []
    return parsed.videos.filter((item): item is StoredVideo => item !== null && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string')
  } catch {
    return []
  }
}

async function writeIndex(root: string, videos: StoredVideo[]): Promise<void> {
  await fs.mkdir(root, { recursive: true })
  const temp = `${indexFile(root)}.${randomUUID()}.tmp`
  await fs.writeFile(temp, JSON.stringify({ videos }, null, 2), 'utf8')
  await fs.rename(temp, indexFile(root))
}

function toWire(entry: StoredVideo): VideoEntry {
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    prompt: entry.prompt,
    model: entry.model,
    mime: entry.mime,
    url: `${VIDEO_API.file}/${encodeURIComponent(entry.file)}`,
    ...entry.size === undefined ? {} : { size: entry.size },
    ...entry.seconds === undefined ? {} : { seconds: entry.seconds },
    ...entry.channelId === undefined ? {} : { channelId: entry.channelId },
    ...entry.channel === undefined ? {} : { channel: entry.channel },
    ...entry.durationMs === undefined ? {} : { durationMs: entry.durationMs },
    ...entry.width === undefined ? {} : { width: entry.width },
    ...entry.height === undefined ? {} : { height: entry.height },
    ...entry.durationSeconds === undefined ? {} : { durationSeconds: entry.durationSeconds },
  }
}

/** List saved videos, newest first. */
export async function listVideos(): Promise<VideoEntry[]> {
  return (await readIndex(imageDataRoot())).slice().sort((a, b) => b.createdAt - a.createdAt).map(toWire)
}

/** Persist one generated video and return it plus the updated list. */
export async function appendVideo(input: VideoEntryInput): Promise<{ entry: VideoEntry; videos: VideoEntry[] }> {
  const root = imageDataRoot()
  return mutateVideos(async () => {
    const previous = await readIndex(root)
    const id = `${Date.now()}-${randomUUID().slice(0, 8)}`
    const file = `${id}.${extensionOf(input.mime)}`
    await fs.mkdir(videosDir(root), { recursive: true })
    await fs.writeFile(path.join(videosDir(root), file), Buffer.from(input.b64, 'base64'))
    const entry: StoredVideo = {
      id,
      createdAt: Date.now(),
      prompt: input.prompt,
      model: input.model,
      mime: input.mime,
      file,
      ...input.size === undefined ? {} : { size: input.size },
      ...input.seconds === undefined ? {} : { seconds: input.seconds },
      ...input.channelId === undefined ? {} : { channelId: input.channelId },
      ...input.channel === undefined ? {} : { channel: input.channel },
      ...input.durationMs === undefined ? {} : { durationMs: input.durationMs },
      ...input.width === undefined ? {} : { width: input.width },
      ...input.height === undefined ? {} : { height: input.height },
      ...input.durationSeconds === undefined ? {} : { durationSeconds: input.durationSeconds },
    }
    const next = [entry, ...previous]
    try {
      await writeIndex(root, next)
    } catch (error) {
      await fs.rm(path.join(videosDir(root), file), { force: true }).catch(() => {})
      throw error
    }
    return { entry: toWire(entry), videos: next.slice().sort((a, b) => b.createdAt - a.createdAt).map(toWire) }
  })
}

/** Remove one video (metadata + file). */
export async function removeVideo(id: string): Promise<VideoEntry[]> {
  const root = imageDataRoot()
  return mutateVideos(async () => {
    const previous = await readIndex(root)
    const target = previous.find(entry => entry.id === id)
    if (target === undefined) return previous.slice().sort((a, b) => b.createdAt - a.createdAt).map(toWire)
    const next = previous.filter(entry => entry.id !== id)
    await writeIndex(root, next)
    if (path.basename(target.file) === target.file) await fs.rm(path.join(videosDir(root), target.file), { force: true }).catch(() => {})
    return next.slice().sort((a, b) => b.createdAt - a.createdAt).map(toWire)
  })
}

/** Read one stored video file for streaming. */
export async function readVideo(file: string): Promise<{ mime: string; data: Buffer } | undefined> {
  if (file === '' || path.basename(file) !== file || file.includes('/') || file.includes('\\')) return undefined
  const ext = path.extname(file).toLowerCase()
  if (!['.mp4', '.webm', '.mov', '.avi', '.mpg', '.mpeg'].includes(ext)) return undefined
  try {
    const data = await fs.readFile(path.join(videosDir(imageDataRoot()), file))
    return { mime: mimeOfFile(file), data }
  } catch {
    return undefined
  }
}
