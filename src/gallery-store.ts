/**
 * Host-persisted gallery (user-curated favorites): mirrors the history store
 * (image files + an index.json under ~/.dsh/dsh-imagegen/gallery/) but with no
 * size cap — every entry is an explicit user choice. Appends are deduplicated
 * by image content so re-adding the same image can organize the existing entry.
 *
 * Framework-free (node:fs + node:crypto only) so the route layer can drive it
 * directly.
 */

import { promises as fs } from 'node:fs'
import { pickImageMetadata } from './image-metadata.ts'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { GALLERY_API, GALLERY_FOLDER_NAME_LIMIT, GALLERY_OCR_TEXT_LIMIT, type GalleryContents, type GalleryFolder, type GalleryFolderAction, type GalleryPlacement, type GenerateMode, type HistoryEntry, type HistoryEntryInput, type TrashedEntry } from './protocol.ts'
import { sanitizeRefName } from './ref-name.ts'
import { readThumbnail, removeThumbnail, thumbnailFileOf, writeThumbnail } from './image-thumbnails.ts'
import { notifyImageSaved } from './storage-sync.ts'
import { imageDataRoot } from './image-storage-path.ts'

function galleryDir(): string { return path.join(imageDataRoot(), 'gallery') }
function indexPath(): string { return path.join(galleryDir(), 'index.json') }
function imagesDir(): string { return path.join(galleryDir(), 'images') }
function trashPath(): string { return path.join(galleryDir(), 'trash.json') }

/** One gallery entry carries the same wire shape as a history entry. */
export interface GalleryAppendResult {
  /** The full gallery list after the append (newest first). */
  entries: HistoryEntry[]
  /** Whether a new entry was added or an existing one was reused. */
  added: boolean
}

export class GalleryFolderError extends Error {
  readonly code: 'gallery-folder-name' | 'gallery-folder-duplicate' | 'gallery-folder-missing' | 'gallery-entry-missing'

  constructor(code: GalleryFolderError['code'], message: string) {
    super(message)
    this.code = code
  }
}

// Gallery mutations read and replace one shared index. Serialize them so
// overlapping requests cannot each read an old index and lose the other's row.
let pendingMutation: Promise<void> = Promise.resolve()

function mutateGallery<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingMutation.then(operation, operation)
  pendingMutation = next.then(() => undefined, () => undefined)
  return next
}

/** Run a storage-governance operation under the same lock as gallery writes. */
export function withGalleryStoreLock<T>(operation: () => Promise<T>): Promise<T> {
  return mutateGallery(operation)
}

/** One image's on-disk record (file name + mime, never base64). */
interface StoredImage {
  file: string
  mime: string
  revisedPrompt?: string
  durationMs?: number
  width?: number
  height?: number
  model?: string
  channelId?: string
  channel?: string
  upstream?: string
}

/** One entry's on-disk record. `hash` fingerprints the first image so the
 *  store can refuse duplicate appends cheaply. */
interface StoredEntry {
  id: string
  createdAt: number
  mode: GenerateMode
  model: string
  prompt: string
  size: string
  quality: string
  qualityTier?: string
  detail: string
  n: number
  images: StoredImage[]
  hash?: string
  refName?: string
  tags?: string[]
  ocrText?: string
  folderId?: string
  guestVisible?: boolean
  channelId?: string
  channel?: string
  workflow?: 'ecommerce'
  projectId?: string
  projectName?: string
  slotKey?: string
  slotLabel?: string
  canvas?: HistoryEntryInput['canvas']
}

/** The index.json shape. */
interface IndexFile {
  entries: StoredEntry[]
  folders: GalleryFolder[]
}

/** One soft-deleted gallery entry. Its files stay in place until purge. */
interface TrashRecord {
  deletedAt: number
  entry: StoredEntry
}

interface TrashFile {
  entries: TrashRecord[]
}

/** File extension for a MIME type (image file names). */
function extensionOf(mime: string): string {
  switch (mime.split(';')[0]!.trim()) {
    case 'image/jpeg': return 'jpg'
    case 'image/webp': return 'webp'
    case 'image/gif': return 'gif'
    default: return 'png'
  }
}

/** MIME type for a stored image file name (image route responses). */
function mimeOfFile(file: string): string {
  const ext = path.extname(file).toLowerCase()
  switch (ext) {
    case '.jpg':
    case '.jpeg': return 'image/jpeg'
    case '.webp': return 'image/webp'
    case '.gif': return 'image/gif'
    default: return 'image/png'
  }
}

/** Sanitize an entry id for use as a file-name prefix. */
function safeId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9-]/g, '-')
  return cleaned === '' ? 'entry' : cleaned
}

/** Short content fingerprint of the entry's first image. */
function fingerprint(input: HistoryEntryInput): string | undefined {
  const first = input.images[0]
  if (first === undefined) return undefined
  return createHash('sha1').update(first.b64).digest('hex')
}

/** Ensure the storage directories exist. */
async function ensureDirs(): Promise<void> {
  await fs.mkdir(imagesDir(), { recursive: true })
}

/** Keep the newest backups only, so repeated corruption cannot grow unbounded. */
async function trimQuarantine(dir: string, prefix: string, keep: number): Promise<void> {
  try {
    const names = (await fs.readdir(dir)).filter(name => name.startsWith(prefix)).sort()
    for (const name of names.slice(0, Math.max(0, names.length - keep))) {
      await fs.rm(path.join(dir, name), { force: true })
    }
  } catch {
    // Best effort: pruning old backups must not block the read path.
  }
}

/**
 * Copy a corrupt index aside before the next write can overwrite it. Every
 * distinct corruption episode gets its own backup (detected by file
 * size+mtime), re-reads of the same corrupt file do not, and only the newest
 * three backups are kept so repeated corruption cannot accumulate files.
 */
let quarantineSignature = ''

async function quarantineIndex(): Promise<void> {
  try {
    const stat = await fs.stat(indexPath())
    const signature = `${indexPath()}:${stat.size}:${stat.mtimeMs}`
    if (signature === quarantineSignature) return
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const prefix = 'index.json.bad-'
    await fs.copyFile(indexPath(), path.join(galleryDir(), `${prefix}${stamp}`))
    quarantineSignature = signature
    await trimQuarantine(galleryDir(), prefix, 3)
  } catch {
    // Best effort: a failing backup must not block the read path.
  }
}

/** Read the index, tolerating a missing/corrupt file. A corrupt file is backed
 *  up (see quarantineIndex) instead of being silently overwritten by the next
 *  write, so the previous gallery stays recoverable by hand. A failed read
 *  (EACCES, EBUSY, ...) is not "empty": reporting it as empty would let the
 *  next append replace the index without a backup. */
async function readIndex(): Promise<IndexFile> {
  let raw: string
  try {
    raw = await fs.readFile(indexPath(), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { entries: [], folders: [] }
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    await quarantineIndex()
    return { entries: [], folders: [] }
  }
  if (parsed === null || typeof parsed !== 'object') {
    await quarantineIndex()
    return { entries: [], folders: [] }
  }
  const { entries, folders: rawFolders = [] } = parsed as { entries?: unknown; folders?: unknown }
  if (!Array.isArray(entries)) {
    await quarantineIndex()
    return { entries: [], folders: [] }
  }
  const valid = entries.filter(isStoredEntry)
  const folders = Array.isArray(rawFolders) ? rawFolders.filter(isStoredFolder) : []
  const folderIds = new Set(folders.map(folder => folder.id))
  const unknownFolders = valid.filter(entry => entry.folderId !== undefined && !folderIds.has(entry.folderId))
  if (valid.length !== entries.length || !Array.isArray(rawFolders) || folders.length !== rawFolders.length || unknownFolders.length > 0) {
    // Partial corruption: keep serving the valid rows, but preserve what was
    // on disk before the next write drops the invalid ones.
    await quarantineIndex()
  }
  for (const entry of unknownFolders) delete entry.folderId
  return { entries: valid, folders }
}

/** Persist the index. */
async function writeIndex(index: IndexFile): Promise<void> {
  await ensureDirs()
  const tmp = `${indexPath()}.tmp-${process.pid}`
  try {
    await fs.writeFile(tmp, JSON.stringify(index), 'utf8')
    await fs.rename(tmp, indexPath())
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

/** Read the trash; a corrupt trash file is an error rather than silently empty. */
async function readTrash(): Promise<TrashRecord[]> {
  let raw: string
  try {
    raw = await fs.readFile(trashPath(), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const invalidTrash = 'Gallery trash is invalid (trash.json). Existing trash was preserved.'
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch (error) { throw new Error(invalidTrash, { cause: error }) }
  const entries = (parsed as Partial<TrashFile> | null)?.entries
  if (!Array.isArray(entries) || !entries.every(record => record !== null && typeof record === 'object'
    && typeof (record as TrashRecord).deletedAt === 'number'
    && isStoredEntry((record as TrashRecord).entry))) throw new Error(invalidTrash)
  return entries
}

/** Persist the trash atomically. */
async function writeTrash(entries: TrashRecord[]): Promise<void> {
  await ensureDirs()
  const payload: TrashFile = { entries }
  const file = trashPath()
  const tmp = `${file}.tmp-${process.pid}`
  try {
    await fs.writeFile(tmp, JSON.stringify(payload), 'utf8')
    await fs.rename(tmp, file)
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

/** Move entries into the trash (replacing any stale trash copy of the same id). */
async function archiveEntries(entries: StoredEntry[]): Promise<void> {
  if (entries.length === 0) return
  const ids = new Set(entries.map(entry => entry.id))
  const trash = await readTrash()
  const deletedAt = Date.now()
  const next: TrashRecord[] = [
    ...entries.map(entry => ({ deletedAt, entry })),
    ...trash.filter(record => !ids.has(record.entry.id)),
  ]
  await writeTrash(next)
}

/** Map trash records onto the wire shape. */
function trashToWire(records: TrashRecord[]): TrashedEntry[] {
  return records.map(record => ({ kind: 'gallery', deletedAt: record.deletedAt, item: toWire(record.entry) }))
}

function isStoredFolder(value: unknown): value is GalleryFolder {
  if (value === null || typeof value !== 'object') return false
  const folder = value as Record<string, unknown>
  return typeof folder.id === 'string' && folder.id !== '' && typeof folder.name === 'string' && folder.name.trim() !== ''
}

/** Structural guard for a stored entry. */
function isStoredEntry(value: unknown): value is StoredEntry {
  if (value === null || typeof value !== 'object') return false
  const entry = value as Record<string, unknown>
  return typeof entry.id === 'string'
    && typeof entry.createdAt === 'number'
    && (entry.mode === 'text' || entry.mode === 'edit')
    && (entry.workflow === undefined || entry.workflow === 'ecommerce')
    && (entry.projectId === undefined || typeof entry.projectId === 'string')
    && (entry.projectName === undefined || typeof entry.projectName === 'string')
    && (entry.slotKey === undefined || typeof entry.slotKey === 'string')
    && (entry.slotLabel === undefined || typeof entry.slotLabel === 'string')
    && (entry.guestVisible === undefined || typeof entry.guestVisible === 'boolean')
    && typeof entry.prompt === 'string'
    && Array.isArray(entry.images)
    && entry.images.every(image => {
      if (image === null || typeof image !== 'object') return false
      const record = image as Record<string, unknown>
      return typeof record.file === 'string' && typeof record.mime === 'string'
    })
}

/** Remove one entry's image files (best effort). */
async function removeImageFiles(images: StoredImage[]): Promise<void> {
  for (const image of images) {
    try { await fs.rm(path.join(imagesDir(), image.file), { force: true }) } catch { /* ignore */ }
    await removeThumbnail(galleryDir(), image.file)
  }
}

/** Project a stored entry onto the wire shape (image URLs). */
function toWire(entry: StoredEntry): HistoryEntry {
  const refName = sanitizeRefName(entry.refName)
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    mode: entry.mode,
    model: entry.model,
    prompt: entry.prompt,
    size: entry.size,
    quality: entry.quality,
    ...entry.qualityTier === undefined ? {} : { qualityTier: entry.qualityTier },
    detail: entry.detail,
    n: entry.n,
    images: entry.images.map(image => {
      const thumb = thumbnailFileOf(image.file)
      return {
        url: `/api/dsh-imagegen/gallery/image/${image.file}`,
        mime: image.mime,
        ...thumb === undefined ? {} : { thumbUrl: `${GALLERY_API.thumbnail}/${thumb}` },
        ...image.revisedPrompt === undefined ? {} : { revisedPrompt: image.revisedPrompt },
        ...image.durationMs === undefined ? {} : { durationMs: image.durationMs },
        ...pickImageMetadata(image),
      }
    }),
    ...refName === undefined ? {} : { refName },
    ...entry.tags === undefined ? {} : { tags: entry.tags },
    ...entry.ocrText === undefined ? {} : { ocrText: entry.ocrText },
    ...entry.folderId === undefined ? {} : { folderId: entry.folderId },
    ...entry.guestVisible === false ? { guestVisible: false } : {},
    ...entry.channel === undefined ? {} : { channel: entry.channel },
    ...entry.channelId === undefined ? {} : { channelId: entry.channelId },
    ...entry.workflow === undefined ? {} : { workflow: entry.workflow },
    ...entry.projectId === undefined ? {} : { projectId: entry.projectId },
    ...entry.projectName === undefined ? {} : { projectName: entry.projectName },
    ...entry.slotKey === undefined ? {} : { slotKey: entry.slotKey },
    ...entry.slotLabel === undefined ? {} : { slotLabel: entry.slotLabel },
    ...entry.canvas === undefined ? {} : { canvas: entry.canvas },
  }
}

/** List the persisted gallery, newest first, as wire entries. */
export async function listGallery(): Promise<HistoryEntry[]> {
  return (await listGalleryContents()).entries
}

export async function listGalleryContents(): Promise<GalleryContents> {
  const { entries, folders } = await readIndex()
  return { entries: entries.map(toWire), folders }
}

function normalizedTags(tags: string[]): string[] {
  return [...new Set(tags.map(tag => tag.trim()).filter(Boolean))].slice(0, 20)
}

/** Trim, collapse whitespace runs and cap OCR text saved on a gallery entry. */
export function normalizedOcrText(text: string | undefined): string | undefined {
  if (typeof text !== 'string') return undefined
  const cleaned = text.replace(/\s+/gu, ' ').trim().slice(0, GALLERY_OCR_TEXT_LIMIT)
  return cleaned === '' ? undefined : cleaned
}

function requireFolder(folders: GalleryFolder[], id: string): GalleryFolder {
  const folder = folders.find(item => item.id === id)
  if (folder === undefined) throw new GalleryFolderError('gallery-folder-missing', 'Gallery folder no longer exists')
  return folder
}

function folderName(folders: GalleryFolder[], name: string, exceptId?: string): string {
  const trimmed = name.trim()
  if (trimmed === '' || trimmed.length > GALLERY_FOLDER_NAME_LIMIT) {
    throw new GalleryFolderError('gallery-folder-name', 'Invalid gallery folder name')
  }
  if (folders.some(folder => folder.id !== exceptId && folder.name.toLowerCase() === trimmed.toLowerCase())) {
    throw new GalleryFolderError('gallery-folder-duplicate', 'A gallery folder with this name already exists')
  }
  return trimmed
}

function placeEntry(entry: StoredEntry, folderId: string | null): void {
  if (folderId === null) delete entry.folderId
  else entry.folderId = folderId
}

/** Append or organize an image in the same transaction as content deduplication. */
export async function appendGallery(input: HistoryEntryInput, placement?: GalleryPlacement): Promise<GalleryAppendResult> {
  return mutateGallery(async () => {
    const index = await readIndex()
    if (placement !== undefined && placement.folderId !== null) requireFolder(index.folders, placement.folderId)
    const hash = fingerprint(input)
    const existing = hash === undefined ? undefined : index.entries.find(entry => entry.hash === hash)
    if (existing !== undefined) {
      if (placement !== undefined) {
        placeEntry(existing, placement.folderId)
        if (placement.tags.length > 0) existing.tags = normalizedTags([...(existing.tags ?? []), ...placement.tags])
        await writeIndex(index)
      }
      return { entries: index.entries.map(toWire), added: false }
    }
    await ensureDirs()
    const prefix = safeId(input.id)
    const storedImages: StoredImage[] = []
    const refName = sanitizeRefName(input.refName)
    const entry: StoredEntry = {
      id: input.id,
      createdAt: input.createdAt,
      mode: input.mode,
      model: input.model,
      prompt: input.prompt,
      size: input.size,
      quality: input.quality,
      ...input.qualityTier === undefined ? {} : { qualityTier: input.qualityTier },
      detail: input.detail,
      n: input.n,
      images: storedImages,
      ...hash === undefined ? {} : { hash },
      ...refName === undefined ? {} : { refName },
      ...input.channelId === undefined ? {} : { channelId: input.channelId },
      ...input.channel === undefined ? {} : { channel: input.channel },
      ...input.workflow === undefined ? {} : { workflow: input.workflow },
      ...normalizedOcrText(input.ocrText) === undefined ? {} : { ocrText: normalizedOcrText(input.ocrText) },
      ...input.projectId === undefined ? {} : { projectId: input.projectId },
      ...input.projectName === undefined ? {} : { projectName: input.projectName },
      ...input.slotKey === undefined ? {} : { slotKey: input.slotKey },
      ...input.slotLabel === undefined ? {} : { slotLabel: input.slotLabel },
      ...input.guestVisible === false ? { guestVisible: false } : {},
      ...input.canvas === undefined ? {} : { canvas: input.canvas },
    }
    if (placement !== undefined) {
      placeEntry(entry, placement.folderId)
      if (placement.tags.length > 0) entry.tags = normalizedTags(placement.tags)
    }
    try {
      for (const [position, image] of input.images.entries()) {
        const file = `${prefix}-${position}.${extensionOf(image.mime)}`
        const handle = await fs.open(path.join(imagesDir(), file), 'wx')
        storedImages.push({
          file,
          mime: image.mime,
          ...image.revisedPrompt === undefined ? {} : { revisedPrompt: image.revisedPrompt },
          ...image.durationMs === undefined ? {} : { durationMs: image.durationMs },
          ...pickImageMetadata(image),
        })
        try { await handle.writeFile(Buffer.from(image.b64, 'base64')) } finally { await handle.close() }
      }
      index.entries.unshift(entry)
      await writeIndex(index)
    } catch (error) {
      await removeImageFiles(storedImages)
      throw error
    }
    for (const image of storedImages) notifyImageSaved('gallery', path.join(imagesDir(), image.file))
    return { entries: index.entries.map(toWire), added: true }
  })
}

/** Move one entry to the trash (files stay until purge). */
export async function removeGallery(id: string): Promise<HistoryEntry[]> {
  return mutateGallery(async () => {
    const index = await readIndex()
    const target = index.entries.find(entry => entry.id === id)
    index.entries = index.entries.filter(entry => entry.id !== id)
    if (target !== undefined) await archiveEntries([target])
    await writeIndex(index)
    return index.entries.map(toWire)
  })
}

/** Replace the user-managed labels for one gallery entry. */
export async function updateGalleryTags(id: string, tags: string[]): Promise<HistoryEntry[]> {
  return mutateGallery(async () => {
    const index = await readIndex()
    const target = index.entries.find(entry => entry.id === id)
    if (target !== undefined) target.tags = normalizedTags(tags)
    await writeIndex(index)
    return index.entries.map(toWire)
  })
}

/** Persist OCR text on one gallery entry (empty text clears it). */
export async function updateGalleryOcr(id: string, text: string): Promise<HistoryEntry[]> {
  return mutateGallery(async () => {
    const index = await readIndex()
    const target = index.entries.find(entry => entry.id === id)
    if (target === undefined) throw new GalleryFolderError('gallery-entry-missing', 'Gallery entry does not exist')
    const normalized = normalizedOcrText(text)
    if (normalized === undefined) delete target.ocrText
    else target.ocrText = normalized
    await writeIndex(index)
    return index.entries.map(toWire)
  })
}

/** Show or hide one gallery entry in the invited guest portal. */
export async function updateGalleryVisibility(id: string, guestVisible: boolean): Promise<HistoryEntry[]> {
  return mutateGallery(async () => {
    const index = await readIndex()
    const target = index.entries.find(entry => entry.id === id)
    if (target === undefined) throw new GalleryFolderError('gallery-entry-missing', 'Gallery entry does not exist')
    if (guestVisible) delete target.guestVisible
    else target.guestVisible = false
    await writeIndex(index)
    return index.entries.map(toWire)
  })
}

/** Keep folder membership and folder definitions in one atomic index write. */
export async function updateGalleryFolders(request: GalleryFolderAction): Promise<GalleryContents> {
  return mutateGallery(async () => {
    const index = await readIndex()
    switch (request.action) {
      case 'create':
        index.folders.push({ id: randomUUID(), name: folderName(index.folders, request.name) })
        break
      case 'rename':
        requireFolder(index.folders, request.folderId).name = folderName(index.folders, request.name, request.folderId)
        break
      case 'remove':
        requireFolder(index.folders, request.folderId)
        index.folders = index.folders.filter(folder => folder.id !== request.folderId)
        for (const entry of index.entries) {
          if (entry.folderId === request.folderId) placeEntry(entry, null)
        }
        break
      case 'move': {
        if (request.folderId !== null) requireFolder(index.folders, request.folderId)
        const ids = new Set(request.entryIds)
        const entries = index.entries.filter(entry => ids.has(entry.id))
        if (entries.length !== ids.size) throw new GalleryFolderError('gallery-entry-missing', 'A selected gallery image no longer exists')
        for (const entry of entries) placeEntry(entry, request.folderId)
        break
      }
    }
    await writeIndex(index)
    return { entries: index.entries.map(toWire), folders: index.folders }
  })
}

/** Move every entry to the trash. */
export async function clearGallery(): Promise<HistoryEntry[]> {
  return mutateGallery(async () => {
    const { entries, folders } = await readIndex()
    await archiveEntries(entries)
    await writeIndex({ entries: [], folders })
    return []
  })
}

/** List soft-deleted gallery entries, newest deletion first. */
export async function listGalleryTrash(): Promise<TrashedEntry[]> {
  return mutateGallery(async () => trashToWire(await readTrash()))
}

/** Restore trashed entries; a copy already active is simply removed from trash. */
export async function restoreGallery(ids: readonly string[]): Promise<HistoryEntry[]> {
  const targetIds = new Set(ids.filter(id => typeof id === 'string' && id !== ''))
  return mutateGallery(async () => {
    const index = await readIndex()
    const activeIds = new Set(index.entries.map(entry => entry.id))
    const trash = await readTrash()
    const restored = trash.filter(record => targetIds.has(record.entry.id) && !activeIds.has(record.entry.id)).map(record => record.entry)
    const remaining = trash.filter(record => !targetIds.has(record.entry.id))
    const next = { entries: [...restored, ...index.entries].sort((a, b) => b.createdAt - a.createdAt), folders: index.folders }
    await writeIndex(next)
    await writeTrash(remaining)
    return next.entries.map(toWire)
  })
}

/** Permanently delete trashed entries and their files. */
export async function purgeGallery(ids: readonly string[]): Promise<TrashedEntry[]> {
  const targetIds = new Set(ids.filter(id => typeof id === 'string' && id !== ''))
  return mutateGallery(async () => {
    const trash = await readTrash()
    const selected = trash.filter(record => targetIds.has(record.entry.id))
    const remaining = trash.filter(record => !targetIds.has(record.entry.id))
    await writeTrash(remaining)
    for (const record of selected) await removeImageFiles(record.entry.images)
    return trashToWire(remaining)
  })
}

/** Permanently empty the gallery trash. */
export async function emptyGalleryTrash(): Promise<void> {
  return mutateGallery(async () => {
    const trash = await readTrash()
    await writeTrash([])
    for (const record of trash) await removeImageFiles(record.entry.images)
  })
}

/** Save one browser-generated JPEG thumbnail for a gallery image. */
export async function saveGalleryThumb(file: string, dataUrl: string): Promise<string | undefined> {
  return writeThumbnail(galleryDir(), file, dataUrl)
}

/** Read a cached gallery thumbnail; undefined on a cold cache. */
export async function readGalleryThumb(file: string): Promise<Buffer | undefined> {
  return readThumbnail(galleryDir(), file)
}

/** Read one stored image file by its (validated) file name. */
export async function readGalleryImage(file: string): Promise<{ data: Buffer; mime: string } | undefined> {
  // Only accept <id>-<index>.<png|jpg|jpeg|webp|gif> — the exact names this
  // store writes — so the route can never escape the images directory.
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*-[0-9]+\.(png|jpg|jpeg|webp|gif)$/.test(file)) return undefined
  try {
    const data = await fs.readFile(path.join(imagesDir(), file))
    return { data, mime: mimeOfFile(file) }
  } catch {
    return undefined
  }
}
