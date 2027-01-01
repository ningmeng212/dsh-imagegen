/**
 * Self-hosted image bed: publish an image to a durable local file and serve
 * it at a tokenized, public URL so it can be embedded in articles, docs or
 * third-party sites.
 *
 * Records live under `<data root>/image-bed/index.json`, bytes under
 * `<data root>/image-bed/<token>.<ext>`. The public image route is the only
 * anonymous surface, and the unguessable token is the capability.
 */

import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import { IMAGE_BED_API } from './protocol.ts'
import type { ImageBedRecord } from './protocol.ts'

export const IMAGE_BED_DIR = 'image-bed'
export const IMAGE_BED_INDEX = 'index.json'
export const IMAGE_BED_MAX_ITEMS = 300
export const IMAGE_BED_MAX_BYTES = 20 * 1024 * 1024
export const IMAGE_BED_TITLE_MAX = 120
export const IMAGE_BED_TOKEN_BYTES = 18

const MIME_EXT: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

export class ImageBedError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ImageBedError'
    this.code = code
  }
}

let pendingMutation: Promise<unknown> = Promise.resolve()

/** Serialize index mutations so concurrent requests cannot lose records. */
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingMutation.then(operation, operation)
  pendingMutation = next.then(() => undefined, () => undefined)
  return next
}

export function imageBedExtension(mime: string): string | undefined {
  return MIME_EXT[mime]
}

/** Normalize an optional configured public base (origin + path prefix). */
export function normalizeImageBedBaseUrl(raw: string | undefined): string {
  const value = (raw ?? '').trim().replace(/\/+$/, '')
  if (value === '') return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') return ''
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return ''
  }
}

/** Build the public token URL for a published image. */
export function imageBedImageUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${IMAGE_BED_API.image}/${token}`
}

export function isImageBedToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{16,64}$/.test(token)
}

function bedDir(root: string): string {
  return path.join(root, IMAGE_BED_DIR)
}

function indexPath(root: string): string {
  return path.join(bedDir(root), IMAGE_BED_INDEX)
}

function imagePath(root: string, record: ImageBedRecord): string | undefined {
  const extension = imageBedExtension(record.mime)
  if (extension === undefined || !isImageBedToken(record.token)) return undefined
  return path.join(bedDir(root), `${record.token}.${extension}`)
}

function recordOf(value: unknown): ImageBedRecord | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.token !== 'string' || !isImageBedToken(raw.token)) return undefined
  if (typeof raw.mime !== 'string' || imageBedExtension(raw.mime) === undefined) return undefined
  if (typeof raw.createdAt !== 'number' || !Number.isFinite(raw.createdAt)) return undefined
  if (typeof raw.size !== 'number' || !Number.isFinite(raw.size) || raw.size < 0) return undefined
  const views = typeof raw.views === 'number' && Number.isFinite(raw.views) && raw.views >= 0 ? Math.floor(raw.views) : 0
  const title = typeof raw.title === 'string' && raw.title.trim() !== '' ? raw.title.trim().slice(0, IMAGE_BED_TITLE_MAX) : undefined
  return {
    token: raw.token,
    createdAt: raw.createdAt,
    mime: raw.mime,
    size: Math.floor(raw.size),
    views,
    ...title === undefined ? {} : { title },
  }
}

async function readRecords(root: string): Promise<ImageBedRecord[]> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(indexPath(root), 'utf8'))
    const entries = Array.isArray(parsed)
      ? parsed
      : parsed !== null && typeof parsed === 'object' && Array.isArray((parsed as { records?: unknown }).records)
        ? (parsed as { records: unknown[] }).records
        : []
    const records: ImageBedRecord[] = []
    for (const entry of entries) {
      const record = recordOf(entry)
      if (record !== undefined && !records.some(existing => existing.token === record.token)) records.push(record)
    }
    return records
  } catch {
    return []
  }
}

async function writeRecords(root: string, records: ImageBedRecord[]): Promise<void> {
  await fs.mkdir(bedDir(root), { recursive: true })
  const target = indexPath(root)
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(temporary, JSON.stringify({ version: 1, records }, undefined, 2), 'utf8')
  await fs.rename(temporary, target)
}

/** List published images, newest first. */
export async function listImageBedImages(root = imageDataRoot()): Promise<ImageBedRecord[]> {
  return (await readRecords(root)).sort((left, right) => right.createdAt - left.createdAt)
}

/** Publish one image: persist its bytes and a tokenized record. */
export async function publishImageBedImage(
  input: { data: Uint8Array | Buffer; mime: string; title?: string },
  root = imageDataRoot(),
): Promise<ImageBedRecord> {
  const extension = imageBedExtension(input.mime)
  if (extension === undefined) {
    throw new ImageBedError('image-bed-unsupported-type', '只支持 PNG、JPEG、WebP、GIF 图片')
  }
  const bytes = Buffer.from(input.data)
  if (bytes.byteLength === 0) throw new ImageBedError('image-bed-empty', '图片内容为空')
  if (bytes.byteLength > IMAGE_BED_MAX_BYTES) {
    throw new ImageBedError('image-bed-too-large', `图片超过 ${Math.floor(IMAGE_BED_MAX_BYTES / 1024 / 1024)}MB 上限`)
  }
  const title = typeof input.title === 'string' && input.title.trim() !== ''
    ? input.title.trim().slice(0, IMAGE_BED_TITLE_MAX)
    : undefined
  return await mutate(async () => {
    const records = await readRecords(root)
    if (records.length >= IMAGE_BED_MAX_ITEMS) {
      throw new ImageBedError('image-bed-full', `图床最多保存 ${IMAGE_BED_MAX_ITEMS} 张图片，请先撤销不需要的链接`)
    }
    let token = randomBytes(IMAGE_BED_TOKEN_BYTES).toString('base64url')
    while (records.some(record => record.token === token)) token = randomBytes(IMAGE_BED_TOKEN_BYTES).toString('base64url')
    const record: ImageBedRecord = {
      token,
      createdAt: Date.now(),
      mime: input.mime,
      size: bytes.byteLength,
      views: 0,
      ...title === undefined ? {} : { title },
    }
    await fs.mkdir(bedDir(root), { recursive: true })
    await fs.writeFile(path.join(bedDir(root), `${token}.${extension}`), bytes)
    try {
      await writeRecords(root, [...records, record])
    } catch (error) {
      await fs.rm(path.join(bedDir(root), `${token}.${extension}`), { force: true }).catch(() => undefined)
      throw error
    }
    return record
  })
}

/** Revoke one public link: drop the record and the stored bytes. */
export async function revokeImageBedImage(token: string, root = imageDataRoot()): Promise<boolean> {
  return await mutate(async () => {
    const records = await readRecords(root)
    const record = records.find(candidate => candidate.token === token)
    if (record === undefined) return false
    const file = imagePath(root, record)
    if (file !== undefined) await fs.rm(file, { force: true }).catch(() => undefined)
    await writeRecords(root, records.filter(candidate => candidate.token !== token))
    return true
  })
}

/** Read a published image and count one view. */
export async function readImageBedImage(
  token: string,
  root = imageDataRoot(),
): Promise<{ record: ImageBedRecord; data: Buffer } | undefined> {
  if (!isImageBedToken(token)) return undefined
  return await mutate(async () => {
    const records = await readRecords(root)
    const index = records.findIndex(candidate => candidate.token === token)
    if (index < 0) return undefined
    const record = records[index]!
    const file = imagePath(root, record)
    if (file === undefined) return undefined
    let data: Buffer
    try {
      data = await fs.readFile(file)
    } catch {
      return undefined
    }
    const next: ImageBedRecord = { ...record, views: record.views + 1 }
    const updated = [...records]
    updated[index] = next
    await writeRecords(root, updated).catch(() => undefined)
    return { record: next, data }
  })
}
