/**
 * Storage governance: read-only audit plus safe, explicit cleanup actions for
 * the local imagegen data root. Cleanup never derives its own deletion list
 * from guessed paths; it reads the history/gallery indexes and their trash
 * files first and refuses to delete anything if one of those files cannot be
 * understood.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import { clearThumbnails, isStoredImageFile, thumbnailFileOf } from './image-thumbnails.ts'
import { purgeHistory, withHistoryStoreLock } from './history-store.ts'
import { purgeGallery, withGalleryStoreLock } from './gallery-store.ts'
import { computeStorageUsage } from './storage-usage.ts'
import type {
  StorageAudit,
  StorageCleanAction,
  StorageCleanResult,
  StorageTrashSummary,
} from './protocol.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_EXPIRED_DAYS = 3650
const DEFAULT_EXPIRED_DAYS = 30

type FileDir = 'images' | 'refs' | 'gallery-images'

interface FileRef {
  dir: FileDir
  file: string
}

interface ParsedTrashRecord {
  id: string
  deletedAt: number
  files: FileRef[]
}

interface StorageReferences {
  historyImages: Set<string>
  historyRefs: Set<string>
  galleryImages: Set<string>
  historyTrash: ParsedTrashRecord[]
  galleryTrash: ParsedTrashRecord[]
}

export interface StorageAuditOptions {
  now?: number
  expiredDays?: number
}

export interface StorageCleanOptions {
  days?: number
  now?: number
}

function invalid(label: string): Error {
  return new Error(`Storage ${label} is invalid; nothing was deleted.`)
}

function normalizeDays(value: number | undefined): number {
  const days = value ?? DEFAULT_EXPIRED_DAYS
  if (!Number.isInteger(days) || days < 1 || days > MAX_EXPIRED_DAYS) {
    throw new Error(`Storage cleanup days must be an integer between 1 and ${MAX_EXPIRED_DAYS}.`)
  }
  return days
}

async function readJsonFile(file: string, label: string): Promise<unknown | undefined> {
  let raw: string
  try {
    raw = await fs.readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw invalid(label)
  }
}

function entryArray(payload: unknown, label: string): unknown[] {
  if (payload === undefined) return []
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw invalid(label)
  const entries = (payload as Record<string, unknown>).entries
  if (!Array.isArray(entries)) throw invalid(label)
  return entries
}

function imageFilesOf(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw invalid(label)
  return value.map(item => {
    if (item === null || typeof item !== 'object') throw invalid(label)
    const file = (item as Record<string, unknown>).file
    if (typeof file !== 'string' || file === '' || path.basename(file) !== file) throw invalid(label)
    return file
  })
}

function entryFilesOf(entry: unknown, label: string, includeRefs: boolean): { images: string[]; refs: string[] } {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw invalid(label)
  const record = entry as Record<string, unknown>
  const images = imageFilesOf(record.images, label)
  const refs = includeRefs && record.refs !== undefined ? imageFilesOf(record.refs, label) : []
  return { images, refs }
}

function entryIdOf(entry: unknown, label: string): string {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw invalid(label)
  const id = (entry as Record<string, unknown>).id
  if (typeof id !== 'string' || id === '') throw invalid(label)
  return id
}

function trashFilesOf(entry: { images: string[]; refs: string[] }, kind: 'history' | 'gallery'): FileRef[] {
  if (kind === 'gallery') return entry.images.map(file => ({ dir: 'gallery-images', file }))
  return [
    ...entry.images.map(file => ({ dir: 'images' as const, file })),
    ...entry.refs.map(file => ({ dir: 'refs' as const, file })),
  ]
}

function trashRecordsOf(payload: unknown, label: string, kind: 'history' | 'gallery'): ParsedTrashRecord[] {
  const entries = entryArray(payload, label)
  return entries.map(item => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) throw invalid(label)
    const record = item as Record<string, unknown>
    const deletedAt = record.deletedAt
    if (typeof deletedAt !== 'number' || !Number.isFinite(deletedAt)) throw invalid(label)
    const entry = record.entry
    const files = entryFilesOf(entry, label, kind === 'history')
    return {
      id: entryIdOf(entry, label),
      deletedAt,
      files: trashFilesOf(files, kind),
    }
  })
}

async function readReferences(root: string): Promise<StorageReferences> {
  const historyIndex = await readJsonFile(path.join(root, 'index.json'), 'history index (index.json)')
  const historyTrash = await readJsonFile(path.join(root, 'trash.json'), 'history trash (trash.json)')
  const galleryIndex = await readJsonFile(path.join(root, 'gallery', 'index.json'), 'gallery index (gallery/index.json)')
  const galleryTrash = await readJsonFile(path.join(root, 'gallery', 'trash.json'), 'gallery trash (gallery/trash.json)')

  const historyImages = new Set<string>()
  const historyRefs = new Set<string>()
  for (const entry of entryArray(historyIndex, 'history index (index.json)')) {
    const files = entryFilesOf(entry, 'history index (index.json)', true)
    for (const file of files.images) historyImages.add(file)
    for (const file of files.refs) historyRefs.add(file)
    entryIdOf(entry, 'history index (index.json)')
  }

  const galleryImages = new Set<string>()
  for (const entry of entryArray(galleryIndex, 'gallery index (gallery/index.json)')) {
    const files = entryFilesOf(entry, 'gallery index (gallery/index.json)', false)
    for (const file of files.images) galleryImages.add(file)
    entryIdOf(entry, 'gallery index (gallery/index.json)')
  }

  return {
    historyImages,
    historyRefs,
    galleryImages,
    historyTrash: trashRecordsOf(historyTrash, 'history trash (trash.json)', 'history'),
    galleryTrash: trashRecordsOf(galleryTrash, 'gallery trash (gallery/trash.json)', 'gallery'),
  }
}

function filePathOf(root: string, ref: FileRef): string {
  if (ref.dir === 'images') return path.join(root, 'images', ref.file)
  if (ref.dir === 'refs') return path.join(root, 'refs', ref.file)
  return path.join(root, 'gallery', 'images', ref.file)
}

function thumbnailPathOf(root: string, ref: FileRef): string | undefined {
  if (ref.dir === 'refs') return undefined
  const thumb = thumbnailFileOf(ref.file)
  if (thumb === undefined) return undefined
  return ref.dir === 'gallery-images'
    ? path.join(root, 'gallery', 'thumbs', thumb)
    : path.join(root, 'thumbs', thumb)
}

async function fileSize(file: string): Promise<number | undefined> {
  try {
    const stat = await fs.stat(file)
    return stat.isFile() ? stat.size : undefined
  } catch {
    return undefined
  }
}

async function addExistingSize(target: Map<string, number>, file: string | undefined): Promise<void> {
  if (file === undefined || target.has(file)) return
  const size = await fileSize(file)
  if (size !== undefined) target.set(file, size)
}

async function collectFileSizes(root: string, refs: readonly FileRef[], includeThumbs: boolean): Promise<Map<string, number>> {
  const sizes = new Map<string, number>()
  for (const ref of refs) {
    await addExistingSize(sizes, filePathOf(root, ref))
    if (includeThumbs) await addExistingSize(sizes, thumbnailPathOf(root, ref))
  }
  return sizes
}

async function listDirFiles(dir: string): Promise<Array<{ name: string; size: number }>> {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const files: Array<{ name: string; size: number }> = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const size = await fileSize(path.join(dir, entry.name))
    if (size !== undefined) files.push({ name: entry.name, size })
  }
  return files
}

async function collectThumbSizes(root: string): Promise<Map<string, number>> {
  const sizes = new Map<string, number>()
  for (const dir of [path.join(root, 'thumbs'), path.join(root, 'gallery', 'thumbs')]) {
    for (const file of await listDirFiles(dir)) sizes.set(path.join(dir, file.name), file.size)
  }
  return sizes
}

async function findOrphans(root: string, refs: StorageReferences): Promise<FileRef[]> {
  const trashImages = new Set(refs.historyTrash.flatMap(record => record.files.filter(ref => ref.dir === 'images').map(ref => ref.file)))
  const trashRefs = new Set(refs.historyTrash.flatMap(record => record.files.filter(ref => ref.dir === 'refs').map(ref => ref.file)))
  const trashGalleryImages = new Set(refs.galleryTrash.flatMap(record => record.files.filter(ref => ref.dir === 'gallery-images').map(ref => ref.file)))
  const scans: Array<{ dir: FileDir; folder: string; active: Set<string> }> = [
    { dir: 'images', folder: path.join(root, 'images'), active: new Set([...refs.historyImages, ...trashImages]) },
    { dir: 'refs', folder: path.join(root, 'refs'), active: new Set([...refs.historyRefs, ...trashRefs]) },
    { dir: 'gallery-images', folder: path.join(root, 'gallery', 'images'), active: new Set([...refs.galleryImages, ...trashGalleryImages]) },
  ]
  const orphans: FileRef[] = []
  for (const scan of scans) {
    for (const file of await listDirFiles(scan.folder)) {
      if (!isStoredImageFile(file.name) || scan.active.has(file.name)) continue
      orphans.push({ dir: scan.dir, file: file.name })
    }
  }
  return orphans
}

async function summarizeTrash(root: string, records: readonly ParsedTrashRecord[], cutoff: number): Promise<StorageTrashSummary> {
  const all = new Map<string, number>()
  const expired = new Map<string, number>()
  let expiredEntries = 0
  let oldest: number | undefined
  for (const record of records) {
    const sizes = await collectFileSizes(root, record.files, true)
    for (const [file, size] of sizes) all.set(file, size)
    if (record.deletedAt <= cutoff) {
      expiredEntries += 1
      for (const [file, size] of sizes) expired.set(file, size)
    }
    if (oldest === undefined || record.deletedAt < oldest) oldest = record.deletedAt
  }
  const sum = (values: Map<string, number>): number => [...values.values()].reduce((total, value) => total + value, 0)
  return {
    entries: records.length,
    files: all.size,
    bytes: sum(all),
    expiredEntries,
    expiredFiles: expired.size,
    expiredBytes: sum(expired),
    ...oldest === undefined ? {} : { oldestDeletedAt: oldest },
  }
}

/** Inspect reclaimable data without deleting anything. */
export async function computeStorageAudit(root = imageDataRoot(), options: StorageAuditOptions = {}): Promise<StorageAudit> {
  const expiredDays = normalizeDays(options.expiredDays)
  const now = options.now ?? Date.now()
  const cutoff = now - expiredDays * DAY_MS
  const refs = await readReferences(root)
  const orphans = await collectFileSizes(root, await findOrphans(root, refs), true)
  const thumbs = await collectThumbSizes(root)
  return {
    root,
    generatedAt: now,
    expiredDays,
    trash: {
      history: await summarizeTrash(root, refs.historyTrash, cutoff),
      gallery: await summarizeTrash(root, refs.galleryTrash, cutoff),
    },
    thumbnails: { files: thumbs.size, bytes: [...thumbs.values()].reduce((total, size) => total + size, 0) },
    orphans: {
      files: orphans.size,
      bytes: [...orphans.values()].reduce((total, size) => total + size, 0),
    },
  }
}

let pendingClean: Promise<void> = Promise.resolve()

function serializeClean<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingClean.then(operation, operation)
  pendingClean = next.then(() => undefined, () => undefined)
  return next
}

function withStorageLocks<T>(operation: () => Promise<T>): Promise<T> {
  return withHistoryStoreLock(() => withGalleryStoreLock(operation))
}

function sumSizes(sizes: Map<string, number>): number {
  return [...sizes.values()].reduce((total, size) => total + size, 0)
}

/** Run one explicit cleanup action and return a fresh usage report. */
export async function cleanStorage(action: StorageCleanAction, options: StorageCleanOptions = {}): Promise<StorageCleanResult> {
  if (action !== 'thumbs' && action !== 'orphans' && action !== 'trash') {
    throw new Error('Unsupported storage cleanup action.')
  }
  const days = normalizeDays(options.days)
  const now = options.now ?? Date.now()
  const root = imageDataRoot()

  return serializeClean(async () => {
    let removedFiles = 0
    let freedBytes = 0
    let purgedEntries = 0

    if (action === 'thumbs') {
      await withStorageLocks(async () => {
        const sizes = await collectThumbSizes(root)
        removedFiles = sizes.size
        freedBytes = sumSizes(sizes)
        await clearThumbnails(root)
        await clearThumbnails(path.join(root, 'gallery'))
      })
    } else if (action === 'orphans') {
      await withStorageLocks(async () => {
        const refs = await readReferences(root)
        const orphans = await findOrphans(root, refs)
        const sizes = await collectFileSizes(root, orphans, true)
        for (const ref of orphans) {
          await fs.rm(filePathOf(root, ref), { force: true })
          const thumb = thumbnailPathOf(root, ref)
          if (thumb !== undefined) await fs.rm(thumb, { force: true })
        }
        removedFiles = sizes.size
        freedBytes = sumSizes(sizes)
      })
    } else {
      const cutoff = now - days * DAY_MS
      const refs = await readReferences(root)
      const historyIds = refs.historyTrash.filter(record => record.deletedAt <= cutoff).map(record => record.id)
      const galleryIds = refs.galleryTrash.filter(record => record.deletedAt <= cutoff).map(record => record.id)
      const sizes = new Map<string, number>()
      for (const record of [...refs.historyTrash, ...refs.galleryTrash]) {
        if (record.deletedAt > cutoff) continue
        for (const [file, size] of await collectFileSizes(root, record.files, true)) sizes.set(file, size)
      }
      if (historyIds.length > 0) await purgeHistory(historyIds)
      if (galleryIds.length > 0) await purgeGallery(galleryIds)
      purgedEntries = historyIds.length + galleryIds.length
      removedFiles = sizes.size
      freedBytes = sumSizes(sizes)
    }

    return {
      action,
      removedFiles,
      freedBytes,
      purgedEntries,
      usage: await computeStorageUsage(root),
    }
  })
}
