/**
 * Read-only import of the legacy shanliuling/dsh-image-gen server-side gallery
 * mirror. The old browser IndexedDB is not reachable from the host; only the
 * metadata mirror under `image-gen/gallery` can be migrated safely.
 */
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { ImageAttachmentRef, ImageMediaType } from '@deepseek-ai/dsh-attachment'
import type { GalleryPlacement, HistoryEntryInput, LegacyImportPreview, LegacyImportResult } from './protocol.ts'

const MAX_PROMPT_CHARS = 20_000
const ALLOWED_MEDIA_TYPES = new Set<ImageMediaType>(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

/** One validated record from the legacy gallery mirror. */
export interface LegacyGalleryRecord {
  id: string
  createdAt: number
  prompt: string
  attachment: ImageAttachmentRef
  provider?: string
  channel?: string
  model?: string
  aspectRatio?: string
  generationQuality?: string
  tags: string[]
}

/** Result of scanning the legacy gallery and tombstone directories. */
export interface LegacyGalleryScan {
  sourceDir: string
  sourceExists: boolean
  /** Number of .json files encountered in the gallery directory. */
  files: number
  records: LegacyGalleryRecord[]
  skippedInvalid: number
  skippedDeleted: number
}

/** Resolve the legacy plugin's data root using the same DSH home precedence. */
export function legacyGalleryRoot(): string {
  const home = (process.env.DSH_HOME ?? '').trim() || path.join(homedir(), '.dsh')
  return path.join(home, 'image-gen')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseAttachment(value: unknown): ImageAttachmentRef | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.attachmentId !== 'string' || value.attachmentId.trim() === '') return undefined
  if (typeof value.mediaType !== 'string' || !ALLOWED_MEDIA_TYPES.has(value.mediaType as ImageMediaType)) return undefined
  if (!nonNegativeInteger(value.bytes) || !positiveInteger(value.width) || !positiveInteger(value.height)) return undefined
  if (value.name !== undefined && typeof value.name !== 'string') return undefined
  return {
    attachmentId: value.attachmentId as ImageAttachmentRef['attachmentId'],
    mediaType: value.mediaType as ImageMediaType,
    bytes: value.bytes,
    width: value.width,
    height: value.height,
    ...(typeof value.name === 'string' ? { name: value.name } : {}),
  }
}

function parseTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const tags: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const tag = item.trim()
    if (tag === '' || tags.includes(tag)) continue
    tags.push(tag.slice(0, 80))
    if (tags.length >= 20) break
  }
  return tags
}

function parseRecord(value: unknown): LegacyGalleryRecord | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.id !== 'string' || value.id.trim() === '') return undefined
  if (typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt)) return undefined
  const attachment = parseAttachment(value.attachment)
  if (attachment === undefined) return undefined
  return {
    id: value.id,
    createdAt: Math.max(0, Math.floor(value.createdAt)),
    prompt: (typeof value.prompt === 'string' ? value.prompt : '').slice(0, MAX_PROMPT_CHARS),
    attachment,
    ...(typeof value.provider === 'string' && value.provider.trim() !== '' ? { provider: value.provider.trim() } : {}),
    ...(typeof value.channel === 'string' && value.channel.trim() !== '' ? { channel: value.channel.trim() } : {}),
    ...(typeof value.model === 'string' && value.model.trim() !== '' ? { model: value.model.trim() } : {}),
    ...(typeof value.aspectRatio === 'string' && value.aspectRatio.trim() !== '' ? { aspectRatio: value.aspectRatio.trim() } : {}),
    ...(typeof value.generationQuality === 'string' && value.generationQuality.trim() !== '' ? { generationQuality: value.generationQuality.trim() } : {}),
    tags: parseTags(value.tags),
  }
}

async function readJsonFiles(dir: string): Promise<{ names: string[]; exists: boolean }> {
  try {
    const names = await readdir(dir)
    return { names: names.filter(name => name.endsWith('.json')), exists: true }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { names: [], exists: false }
    throw error
  }
}

async function readTombstones(dir: string): Promise<Set<string>> {
  const { names } = await readJsonFiles(dir)
  const ids = new Set<string>()
  for (const name of names) {
    try {
      const value: unknown = JSON.parse(await readFile(path.join(dir, name), 'utf8'))
      if (isRecord(value) && typeof value.id === 'string' && value.id.length > 0) ids.add(value.id)
    } catch {
      // A malformed tombstone must not hide every other record.
    }
  }
  return ids
}

/**
 * Read valid, non-deleted records from the legacy gallery mirror. Malformed or
 * unreadable JSON files and tombstones are counted instead of failing the scan.
 */
export async function scanLegacyGallery(root = legacyGalleryRoot()): Promise<LegacyGalleryScan> {
  const sourceDir = path.join(root, 'gallery')
  const { names, exists } = await readJsonFiles(sourceDir)
  const tombstones = await readTombstones(path.join(root, 'gallery-tombstones'))
  const records: LegacyGalleryRecord[] = []
  let skippedInvalid = 0
  let skippedDeleted = 0
  for (const name of names) {
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(path.join(sourceDir, name), 'utf8'))
    } catch {
      skippedInvalid += 1
      continue
    }
    const record = parseRecord(parsed)
    if (record === undefined) { skippedInvalid += 1; continue }
    if (tombstones.has(record.id)) { skippedDeleted += 1; continue }
    records.push(record)
  }
  records.sort((a, b) => b.createdAt - a.createdAt)
  return { sourceDir, sourceExists: exists, files: names.length, records, skippedInvalid, skippedDeleted }
}

/** Stable current-history id for a legacy record; re-running is idempotent. */
export function legacyHistoryId(id: string): string {
  return `legacy-${id}`
}

/** Build the current history/gallery payload from a validated legacy record. */
export function buildLegacyEntry(record: LegacyGalleryRecord, b64: string): HistoryEntryInput {
  const model = record.model ?? 'legacy-import'
  const channel = record.channel ?? record.provider ?? 'legacy-image-gen'
  return {
    id: legacyHistoryId(record.id),
    createdAt: record.createdAt,
    mode: 'text',
    model,
    prompt: record.prompt,
    size: record.aspectRatio ?? 'auto',
    quality: record.generationQuality ?? 'auto',
    detail: '',
    n: 1,
    images: [{
      b64,
      mime: record.attachment.mediaType,
      width: record.attachment.width,
      height: record.attachment.height,
      model,
      channel,
    }],
    channel,
  }
}

/** Summarize what an import would do without reading image bytes. */
export function legacyImportPreview(scan: LegacyGalleryScan, existingIds: ReadonlySet<string>, attachmentsAvailable: boolean): LegacyImportPreview {
  let alreadyImported = 0
  for (const record of scan.records) {
    if (existingIds.has(legacyHistoryId(record.id))) alreadyImported += 1
  }
  return {
    sourceDir: scan.sourceDir,
    available: scan.sourceExists,
    scanned: scan.files,
    candidates: scan.records.length,
    importable: scan.records.length - alreadyImported,
    alreadyImported,
    skippedInvalid: scan.skippedInvalid,
    skippedDeleted: scan.skippedDeleted,
    attachmentsAvailable,
  }
}

export interface LegacyImportDeps {
  scan: LegacyGalleryScan
  existingIds: ReadonlySet<string>
  readImage: (ref: ImageAttachmentRef) => Promise<{ data: Uint8Array }>
  appendGallery: (entry: HistoryEntryInput, placement?: GalleryPlacement) => Promise<{ added?: boolean } | void>
  appendHistory: (entry: HistoryEntryInput) => Promise<unknown>
}

/**
 * Import every candidate not already present in history. Gallery is written
 * before history so a history failure leaves the record retryable; both stores
 * deduplicate on their own ids/hashes. Image-read or history failures are
 * collected and counted, never allowed to abort the rest of the import.
 */
export async function runLegacyImport(deps: LegacyImportDeps): Promise<LegacyImportResult> {
  let imported = 0
  let failed = 0
  let addedToGallery = 0
  let alreadyImported = 0
  const errors: string[] = []
  for (const record of deps.scan.records) {
    const id = legacyHistoryId(record.id)
    if (deps.existingIds.has(id)) { alreadyImported += 1; continue }
    try {
      const { data } = await deps.readImage(record.attachment)
      if (data.byteLength === 0) throw new Error('empty attachment')
      const entry = buildLegacyEntry(record, Buffer.from(data).toString('base64'))
      const placement: GalleryPlacement | undefined = record.tags.length > 0
        ? { folderId: null, tags: record.tags }
        : undefined
      const galleryResult = await deps.appendGallery(entry, placement)
      if (galleryResult !== null && typeof galleryResult === 'object' && galleryResult.added !== false) addedToGallery += 1
      await deps.appendHistory(entry)
      imported += 1
    } catch (error) {
      failed += 1
      if (errors.length < 5) errors.push(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return {
    imported,
    failed,
    alreadyImported,
    skippedInvalid: deps.scan.skippedInvalid,
    skippedDeleted: deps.scan.skippedDeleted,
    addedToGallery,
    errors,
  }
}
