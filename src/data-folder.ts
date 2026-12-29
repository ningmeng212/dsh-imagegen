/** Safe, read-only listing/download helpers for the in-app data folder browser. */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import type { DataFolderEntry, DataFolderId, DataFolderListing } from './protocol.ts'

const FOLDER_DIRS: Record<DataFolderId, string> = { root: '', history: 'images', gallery: 'gallery' }
const MAX_ENTRIES = 500
const MAX_FILE_BYTES = 64 * 1024 * 1024

export class DataFolderError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'DataFolderError'
    this.code = code
  }
}

export function isDataFolderId(value: unknown): value is DataFolderId {
  return value === 'root' || value === 'history' || value === 'gallery'
}

export function dataFolderRoot(folder: DataFolderId): string {
  const sub = FOLDER_DIRS[folder]
  return sub === '' ? imageDataRoot() : path.join(imageDataRoot(), sub)
}

function publicSegments(relativePath: string): string[] {
  const cleaned = relativePath.replace(/\\/g, '/').replace(/^\/+/, '').trim()
  if (cleaned === '') return []
  const segments = cleaned.split('/')
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..' || segment.includes('\0'))) {
    throw new DataFolderError('invalid-path', 'Invalid data folder path.')
  }
  return segments
}

async function resolveDirectory(folder: DataFolderId, segments: string[]): Promise<{ base: string; dir: string }> {
  const root = dataFolderRoot(folder)
  await fs.mkdir(root, { recursive: true }).catch(() => undefined)
  const base = await fs.realpath(root).catch(() => path.resolve(root))
  const candidate = path.resolve(base, ...segments)
  if (candidate !== base && !candidate.startsWith(`${base}${path.sep}`)) {
    throw new DataFolderError('invalid-path', 'Invalid data folder path.')
  }
  const dir = await fs.realpath(candidate).catch(() => undefined)
  if (dir === undefined) throw new DataFolderError('not-found', 'Data folder not found.')
  if (dir !== base && !dir.startsWith(`${base}${path.sep}`)) {
    throw new DataFolderError('invalid-path', 'Invalid data folder path.')
  }
  const stat = await fs.stat(dir).catch(() => undefined)
  if (stat === undefined || !stat.isDirectory()) throw new DataFolderError('not-found', 'Data folder not found.')
  return { base, dir }
}

function mimeOf(name: string): string {
  switch (path.extname(name).toLowerCase()) {
    case '.png': return 'image/png'
    case '.jpg':
    case '.jpeg': return 'image/jpeg'
    case '.webp': return 'image/webp'
    case '.gif': return 'image/gif'
    case '.bmp': return 'image/bmp'
    case '.svg': return 'image/svg+xml'
    case '.json': return 'application/json'
    case '.txt':
    case '.md': return 'text/plain'
    case '.zip': return 'application/zip'
    default: return 'application/octet-stream'
  }
}

/** List one directory level inside a supported data folder, without following symlinks. */
export async function listDataFolder(folder: DataFolderId, relativePath = ''): Promise<DataFolderListing> {
  const segments = publicSegments(relativePath)
  const { dir } = await resolveDirectory(folder, segments)
  const dirents = await fs.readdir(dir, { withFileTypes: true })
  const entries: DataFolderEntry[] = []
  for (const dirent of dirents) {
    if (dirent.isSymbolicLink() || (!dirent.isDirectory() && !dirent.isFile())) continue
    const full = path.join(dir, dirent.name)
    const stat = await fs.stat(full).catch(() => undefined)
    if (stat === undefined) continue
    entries.push({
      name: dirent.name,
      path: [...segments, dirent.name].join('/'),
      directory: dirent.isDirectory(),
      size: dirent.isDirectory() ? 0 : stat.size,
      modifiedAt: stat.mtimeMs,
    })
  }
  entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
  return {
    path: dir,
    relativePath: segments.join('/'),
    entries: entries.slice(0, MAX_ENTRIES),
    truncated: entries.length > MAX_ENTRIES,
  }
}

/** Read one file under a supported data folder, rejecting traversal and symlink escapes. */
export async function readDataFolderFile(folder: DataFolderId, relativePath: string): Promise<{ data: Buffer; name: string; mime: string; size: number }> {
  const segments = publicSegments(relativePath)
  if (segments.length === 0) throw new DataFolderError('invalid-path', 'A file path is required.')
  const { base, dir } = await resolveDirectory(folder, segments.slice(0, -1))
  const name = segments[segments.length - 1] ?? ''
  const target = path.join(dir, name)
  const stat = await fs.lstat(target).catch(() => undefined)
  if (stat === undefined || stat.isSymbolicLink() || !stat.isFile()) {
    throw new DataFolderError('not-found', 'Data file not found.')
  }
  const real = await fs.realpath(target).catch(() => undefined)
  if (real === undefined || !real.startsWith(`${base}${path.sep}`)) {
    throw new DataFolderError('invalid-path', 'Invalid data folder path.')
  }
  if (stat.size > MAX_FILE_BYTES) throw new DataFolderError('too-large', 'Data file is too large to download.')
  return { data: await fs.readFile(real), name, mime: mimeOf(name), size: stat.size }
}
