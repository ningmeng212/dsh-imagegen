/**
 * Data backup, migration and restore for DSH ImageGen.
 *
 * The archive is a plain ZIP (stored entries, no compression) whose paths are
 * relative to the imagegen data root. It deliberately excludes API secrets,
 * in-flight queues, remote invitation tokens, refreshable template caches and
 * nested backups. Export streams straight to the phone download directory (or
 * `<root>/backups` on a desktop host), so multi-hundred-MB image libraries do
 * not pass through the browser.
 */

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import path from 'node:path'
import { crc32Final, crc32Init, crc32Update } from './zip-store.ts'
import { downloadSaveDirectory } from './download-save.ts'
import { imageDataRoot } from './image-storage-path.ts'
import { PLUGIN_VERSION, type BackupExportResult, type BackupFileInfo, type BackupRestoreResult, type BackupScope, type BackupSource } from './protocol.ts'

/** Marker file inside every archive this module writes. */
export const BACKUP_MANIFEST_FILE = '.dsh-imagegen-backup.json'
export const BACKUP_FORMAT = 'dsh-imagegen-backup'
export const BACKUP_FORMAT_VERSION = 1
export const BACKUP_MAX_ENTRIES = 2_000
export const BACKUP_MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024 - 1

export class BackupError extends Error {
  readonly code: string
  constructor(message: string, code: string) {
    super(message)
    this.name = 'BackupError'
    this.code = code
  }
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_FORMAT_VERSION
  pluginVersion: string
  createdAt: string
  scope: BackupScope
  entries: number
}

interface CollectedEntry {
  name: string
  fullPath: string
  size: number
  mtimeMs: number
}

interface CentralEntry {
  name: string
  method: number
  crc: number
  compressedSize: number
  uncompressedSize: number
  localOffset: number
}

const MAX_FILE_CHUNK = 1024 * 1024
const MAX_EOCD_SEARCH = 66_000
const MAX_CENTRAL_BYTES = 16 * 1024 * 1024
const MAX_MANIFEST_BYTES = 1024 * 1024
const BACKUP_FILE_NAME = /^dsh-imagegen-[A-Za-z0-9._-]+\.zip$/i

function normalizeRelative(root: string, fullPath: string): string {
  return path.relative(root, fullPath).split(path.sep).join('/')
}

function excludedFromBackup(relative: string): boolean {
  if (relative === 'api-keys.json' || relative === 'remote-invites.json' || relative === 'task-queue.json') return true
  if (relative === 'backups' || relative.startsWith('backups/')) return true
  if (relative.startsWith('template-images/')) return true
  if (relative.startsWith('templates/') && relative !== 'templates/favorites.json') return true
  if (relative.split('/').some(part => part.includes('.tmp-'))) return true
  return false
}

function excludedForScope(relative: string, scope: BackupScope): boolean {
  if (excludedFromBackup(relative)) return true
  if (scope === 'full') return false
  const metadataExcluded = ['images/', 'refs/', 'thumbs/', 'gallery/images/', 'gallery/thumbs/', 'canvas/assets/', 'canvas/pages/']
  return metadataExcluded.some(prefix => relative.startsWith(prefix))
}

async function collectEntries(root: string, scope: BackupScope, skipPath?: string): Promise<CollectedEntry[]> {
  const entries: CollectedEntry[] = []
  const walk = async (directory: string): Promise<void> => {
    let children
    try {
      children = await fs.readdir(directory, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    for (const child of children) {
      const fullPath = path.join(directory, child.name)
      if (child.isSymbolicLink()) continue
      const relative = normalizeRelative(root, fullPath)
      if (child.isDirectory()) {
        if (!excludedForScope(relative, scope)) await walk(fullPath)
        continue
      }
      if (!child.isFile() || !relative || excludedForScope(relative, scope)) continue
      if (skipPath !== undefined && path.resolve(fullPath) === path.resolve(skipPath)) continue
      const stat = await fs.stat(fullPath)
      entries.push({ name: relative, fullPath, size: stat.size, mtimeMs: stat.mtimeMs })
    }
  }
  await walk(root)
  entries.sort((left, right) => left.name.localeCompare(right.name))
  if (entries.length + 1 > BACKUP_MAX_ENTRIES) {
    throw new BackupError(`备份文件数量超过 ${BACKUP_MAX_ENTRIES} 个，请先用存储治理清理后再试。`, 'too-many-files')
  }
  return entries
}

async function writeAll(handle: FileHandle, data: Uint8Array): Promise<void> {
  let offset = 0
  while (offset < data.length) {
    const { bytesWritten } = await handle.write(data, offset, data.length - offset, null)
    if (bytesWritten <= 0) throw new Error('写入备份文件失败')
    offset += bytesWritten
  }
}

function dosDateTime(ms: number): { time: number; date: number } {
  const value = new Date(ms)
  const year = Math.max(1980, value.getFullYear())
  return {
    time: (value.getHours() << 11) | (value.getMinutes() << 5) | Math.floor(value.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((value.getMonth() + 1) << 5) | value.getDate(),
  }
}

function localHeader(entry: CollectedEntry): { header: Buffer; name: Buffer; time: number; date: number } {
  const name = Buffer.from(entry.name, 'utf8')
  const { time, date } = dosDateTime(entry.mtimeMs)
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50, 0)
  header.writeUInt16LE(20, 4)
  header.writeUInt16LE(0x0808, 6) // UTF-8 names + data descriptor
  header.writeUInt16LE(0, 8)
  header.writeUInt16LE(time, 10)
  header.writeUInt16LE(date, 12)
  header.writeUInt16LE(name.length, 26)
  return { header, name, time, date }
}

/**
 * Stream one archive to disk. Files are written as ZIP "stored" entries with
 * data descriptors; the central directory carries the real CRC and sizes.
 */
export async function createBackupArchive(options: {
  root?: string
  scope?: BackupScope
  destinationPath: string
  now?: Date
}): Promise<{ path: string; bytes: number; entries: number; manifest: BackupManifest }> {
  const root = path.resolve(options.root ?? imageDataRoot())
  const scope = options.scope ?? 'full'
  const destination = path.resolve(options.destinationPath)
  const now = options.now ?? new Date()
  const collected = await collectEntries(root, scope, destination)
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    pluginVersion: PLUGIN_VERSION,
    createdAt: now.toISOString(),
    scope,
    entries: collected.length + 1,
  }
  const manifestData = Buffer.from(JSON.stringify(manifest), 'utf8')
  const totalBytes = collected.reduce((sum, entry) => sum + entry.size, manifestData.length)
  if (totalBytes > BACKUP_MAX_TOTAL_BYTES) {
    throw new BackupError('备份总体积超过 4 GB，请仅导出元数据或先清理数据。', 'too-large')
  }
  await fs.mkdir(path.dirname(destination), { recursive: true })

  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(destination, 'wx', 0o600)
    let offset = 0
    const central: Array<{ entryName: Buffer; crc: number; size: number; time: number; date: number; offset: number }> = []

    // Manifest entry (ASCII name, stored).
    {
      const name = Buffer.from(BACKUP_MANIFEST_FILE, 'utf8')
      const { time, date } = dosDateTime(now.getTime())
      const header = Buffer.alloc(30)
      header.writeUInt32LE(0x04034b50, 0)
      header.writeUInt16LE(20, 4)
      header.writeUInt16LE(0x0808, 6)
      header.writeUInt16LE(0, 8)
      header.writeUInt16LE(time, 10)
      header.writeUInt16LE(date, 12)
      header.writeUInt16LE(name.length, 26)
      const localOffset = offset
      await writeAll(handle, header)
      await writeAll(handle, name)
      await writeAll(handle, manifestData)
      const crc = crc32Final(crc32Update(crc32Init(), manifestData))
      const descriptor = Buffer.alloc(16)
      descriptor.writeUInt32LE(0x08074b50, 0)
      descriptor.writeUInt32LE(crc, 4)
      descriptor.writeUInt32LE(manifestData.length, 8)
      descriptor.writeUInt32LE(manifestData.length, 12)
      await writeAll(handle, descriptor)
      offset += 30 + name.length + manifestData.length + 16
      central.push({ entryName: name, crc, size: manifestData.length, time, date, offset: localOffset })
    }

    for (const entry of collected) {
      const { header, name, time, date } = localHeader(entry)
      const localOffset = offset
      await writeAll(handle, header)
      await writeAll(handle, name)
      let crc = crc32Init()
      let written = 0
      const source = await fs.open(entry.fullPath, 'r')
      try {
        const buffer = Buffer.allocUnsafe(MAX_FILE_CHUNK)
        while (true) {
          const { bytesRead } = await source.read(buffer, 0, buffer.length, null)
          if (bytesRead <= 0) break
          const chunk = buffer.subarray(0, bytesRead)
          await writeAll(handle, chunk)
          crc = crc32Update(crc, chunk)
          written += bytesRead
        }
      } finally {
        await source.close()
      }
      const crcValue = crc32Final(crc)
      const descriptor = Buffer.alloc(16)
      descriptor.writeUInt32LE(0x08074b50, 0)
      descriptor.writeUInt32LE(crcValue, 4)
      descriptor.writeUInt32LE(written, 8)
      descriptor.writeUInt32LE(written, 12)
      await writeAll(handle, descriptor)
      offset += 30 + name.length + written + 16
      central.push({ entryName: name, crc: crcValue, size: written, time, date, offset: localOffset })
    }

    const centralStart = offset
    for (const entry of central) {
      const header = Buffer.alloc(46)
      header.writeUInt32LE(0x02014b50, 0)
      header.writeUInt16LE(20, 4)
      header.writeUInt16LE(20, 6)
      header.writeUInt16LE(0x0808, 8)
      header.writeUInt16LE(0, 10)
      header.writeUInt16LE(entry.time, 12)
      header.writeUInt16LE(entry.date, 14)
      header.writeUInt32LE(entry.crc, 16)
      header.writeUInt32LE(entry.size, 20)
      header.writeUInt32LE(entry.size, 24)
      header.writeUInt16LE(entry.entryName.length, 28)
      header.writeUInt32LE(entry.offset, 42)
      await writeAll(handle, header)
      await writeAll(handle, entry.entryName)
      offset += 46 + entry.entryName.length
    }
    const centralSize = offset - centralStart
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(central.length, 8)
    eocd.writeUInt16LE(central.length, 10)
    eocd.writeUInt32LE(centralSize, 12)
    eocd.writeUInt32LE(centralStart, 16)
    await writeAll(handle, eocd)
    offset += 22
    await handle.sync()
    await handle.close()
    handle = undefined
    const stat = await fs.stat(destination)
    return { path: destination, bytes: stat.size, entries: central.length, manifest }
  } catch (error) {
    if (handle !== undefined) await handle.close().catch(() => undefined)
    await fs.rm(destination, { force: true }).catch(() => undefined)
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new BackupError('同名备份文件已存在，请重试。', 'exists')
    }
    throw error
  }
}

function backupStamp(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`
}

function backupBaseName(scope: BackupScope, now: Date): string {
  return `dsh-imagegen-${scope === 'full' ? 'backup' : 'meta'}-${backupStamp(now)}.zip`
}

async function uniquePath(directory: string, baseName: string): Promise<string> {
  const extension = path.extname(baseName)
  const stem = baseName.slice(0, baseName.length - extension.length)
  for (let index = 1; index <= 999; index += 1) {
    const candidate = path.join(directory, index === 1 ? baseName : `${stem}-${index}${extension}`)
    try {
      await fs.access(candidate)
    } catch {
      return candidate
    }
  }
  throw new BackupError('无法生成唯一的备份文件名', 'name-exhausted')
}

/** Export a backup to the phone download folder when available, otherwise `<root>/backups`. */
export async function exportBackup(scope: BackupScope = 'full', options: {
  root?: string
  now?: Date
  downloadDirectory?: string | null
} = {}): Promise<BackupExportResult> {
  const root = path.resolve(options.root ?? imageDataRoot())
  const now = options.now ?? new Date()
  const downloadDirectory = options.downloadDirectory !== undefined
    ? options.downloadDirectory
    : (await downloadSaveDirectory()) ?? null
  const internal = path.join(root, 'backups')
  const directory = downloadDirectory ?? internal
  await fs.mkdir(directory, { recursive: true })
  const destination = await uniquePath(directory, backupBaseName(scope, now))
  const archive = await createBackupArchive({ root, scope, destinationPath: destination, now })
  const file: BackupFileInfo = {
    name: path.basename(destination),
    source: downloadDirectory !== null ? 'download' : 'internal',
    bytes: archive.bytes,
    modifiedAt: now.getTime(),
  }
  return { file, path: destination, bytes: archive.bytes, entries: archive.entries, scope }
}

/** List backup ZIPs available on the phone download folder and in `<root>/backups`. */
export async function listBackupFiles(options: {
  root?: string
  downloadDirectory?: string | null
} = {}): Promise<BackupFileInfo[]> {
  const root = path.resolve(options.root ?? imageDataRoot())
  const downloadDirectory = options.downloadDirectory !== undefined
    ? options.downloadDirectory
    : (await downloadSaveDirectory()) ?? null
  const candidates: Array<{ directory: string; source: BackupSource }> = []
  if (downloadDirectory !== null) candidates.push({ directory: downloadDirectory, source: 'download' })
  candidates.push({ directory: path.join(root, 'backups'), source: 'internal' })
  const files: BackupFileInfo[] = []
  for (const candidate of candidates) {
    let names: string[]
    try {
      names = await fs.readdir(candidate.directory)
    } catch {
      continue
    }
    for (const name of names) {
      if (!BACKUP_FILE_NAME.test(name)) continue
      try {
        const stat = await fs.stat(path.join(candidate.directory, name))
        if (!stat.isFile()) continue
        files.push({ name, source: candidate.source, bytes: stat.size, modifiedAt: stat.mtimeMs })
      } catch {
        // A file disappearing while listing should not break the list.
      }
    }
  }
  files.sort((left, right) => right.modifiedAt - left.modifiedAt || left.name.localeCompare(right.name))
  return files
}

function safeEntryName(raw: string): string {
  if (raw === '' || raw.includes('\\') || raw.includes('\0') || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
    throw new BackupError(`备份包含不安全的路径：${raw}`, 'unsafe-path')
  }
  const normalized = path.posix.normalize(raw)
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.startsWith('/')) {
    throw new BackupError(`备份包含不安全的路径：${raw}`, 'unsafe-path')
  }
  return normalized
}

function skippedOnRestore(relative: string): boolean {
  return relative === 'api-keys.json' || relative === 'remote-invites.json' || relative === 'task-queue.json' || relative === 'backups' || relative.startsWith('backups/')
}

async function readCentralDirectory(handle: FileHandle, size: number): Promise<CentralEntry[]> {
  if (size < 22) throw new BackupError('文件不是有效的 ZIP 备份', 'invalid-archive')
  const tailLength = Math.min(size, MAX_EOCD_SEARCH)
  const tail = Buffer.alloc(tailLength)
  await handle.read(tail, 0, tailLength, size - tailLength)
  let eocd = -1
  for (let index = tailLength - 22; index >= 0; index -= 1) {
    if (tail.readUInt32LE(index) === 0x06054b50) { eocd = index; break }
  }
  if (eocd < 0) throw new BackupError('文件不是有效的 ZIP 备份', 'invalid-archive')
  const count = tail.readUInt16LE(eocd + 10)
  if (count === 0) throw new BackupError('备份为空', 'empty-archive')
  if (count > BACKUP_MAX_ENTRIES) throw new BackupError(`备份文件数量超过 ${BACKUP_MAX_ENTRIES} 个`, 'too-many-files')
  const centralSize = tail.readUInt32LE(eocd + 12)
  const centralOffset = tail.readUInt32LE(eocd + 16)
  if (centralSize > MAX_CENTRAL_BYTES || centralOffset + centralSize > size) {
    throw new BackupError('ZIP 中央目录损坏或过大', 'invalid-archive')
  }
  const central = Buffer.alloc(centralSize)
  await handle.read(central, 0, centralSize, centralOffset)
  const entries: CentralEntry[] = []
  let cursor = 0
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > central.length || central.readUInt32LE(cursor) !== 0x02014b50) {
      throw new BackupError('ZIP 中央目录损坏', 'invalid-archive')
    }
    const method = central.readUInt16LE(cursor + 10)
    const crc = central.readUInt32LE(cursor + 16)
    const compressedSize = central.readUInt32LE(cursor + 20)
    const uncompressedSize = central.readUInt32LE(cursor + 24)
    const nameLength = central.readUInt16LE(cursor + 28)
    const extraLength = central.readUInt16LE(cursor + 30)
    const commentLength = central.readUInt16LE(cursor + 32)
    const localOffset = central.readUInt32LE(cursor + 42)
    if (cursor + 46 + nameLength > central.length) throw new BackupError('ZIP 中央目录损坏', 'invalid-archive')
    const name = central.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8')
    entries.push({ name, method, crc, compressedSize, uncompressedSize, localOffset })
    cursor += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

async function readZipHeader(handle: FileHandle, entry: CentralEntry, size: number): Promise<{ dataStart: number }> {
  if (entry.localOffset + 30 > size) throw new BackupError('ZIP 本地头越界', 'invalid-archive')
  const header = Buffer.alloc(30)
  await handle.read(header, 0, 30, entry.localOffset)
  if (header.readUInt32LE(0) !== 0x04034b50) throw new BackupError('ZIP 本地头损坏', 'invalid-archive')
  const nameLength = header.readUInt16LE(26)
  const extraLength = header.readUInt16LE(28)
  const dataStart = entry.localOffset + 30 + nameLength + extraLength
  if (dataStart + entry.compressedSize > size) throw new BackupError('ZIP 条目越界', 'invalid-archive')
  return { dataStart }
}

async function readStoredEntry(handle: FileHandle, entry: CentralEntry, size: number, maxBytes: number): Promise<Buffer> {
  if (entry.method !== 0 || entry.uncompressedSize !== entry.compressedSize || entry.uncompressedSize > maxBytes) {
    throw new BackupError('备份项使用了不支持的压缩或超过大小限制', 'unsupported-entry')
  }
  const { dataStart } = await readZipHeader(handle, entry, size)
  const buffer = Buffer.alloc(entry.uncompressedSize)
  await handle.read(buffer, 0, buffer.length, dataStart)
  if (crc32Final(crc32Update(crc32Init(), buffer)) !== entry.crc) {
    throw new BackupError('备份项校验失败', 'corrupt-entry')
  }
  return buffer
}

async function extractStoredEntry(handle: FileHandle, entry: CentralEntry, size: number, destination: string): Promise<void> {
  if (entry.method !== 0 || entry.uncompressedSize !== entry.compressedSize) {
    throw new BackupError('备份项使用了不支持的压缩方式', 'unsupported-entry')
  }
  const { dataStart } = await readZipHeader(handle, entry, size)
  const output = await fs.open(destination, 'w', 0o600)
  try {
    const buffer = Buffer.allocUnsafe(MAX_FILE_CHUNK)
    let remaining = entry.compressedSize
    let position = dataStart
    let crc = crc32Init()
    while (remaining > 0) {
      const readSize = Math.min(buffer.length, remaining)
      const { bytesRead } = await handle.read(buffer, 0, readSize, position)
      if (bytesRead <= 0) throw new BackupError('备份文件截断', 'invalid-archive')
      const chunk = buffer.subarray(0, bytesRead)
      await writeAll(output, chunk)
      crc = crc32Update(crc, chunk)
      position += bytesRead
      remaining -= bytesRead
    }
    if (crc32Final(crc) !== entry.crc) throw new BackupError('备份项校验失败', 'corrupt-entry')
  } finally {
    await output.close()
  }
}

function parseManifest(data: Buffer): BackupManifest {
  let parsed: unknown
  try {
    parsed = JSON.parse(data.toString('utf8'))
  } catch {
    throw new BackupError('备份清单损坏', 'invalid-manifest')
  }
  const record = parsed as Partial<BackupManifest> | null
  if (record === null || record.format !== BACKUP_FORMAT || record.version !== BACKUP_FORMAT_VERSION) {
    throw new BackupError('这不是 DSH 生图插件生成的备份', 'invalid-manifest')
  }
  if (record.scope !== 'full' && record.scope !== 'meta') throw new BackupError('备份清单缺少有效范围', 'invalid-manifest')
  if (typeof record.createdAt !== 'string' || typeof record.pluginVersion !== 'string') {
    throw new BackupError('备份清单不完整', 'invalid-manifest')
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    pluginVersion: record.pluginVersion,
    createdAt: record.createdAt,
    scope: record.scope,
    entries: typeof record.entries === 'number' ? record.entries : 0,
  }
}

/** Restore one ZIP file over the data root, keeping a pre-restore snapshot beside it. */
export async function restoreBackupArchive(zipPath: string, options: {
  root?: string
  now?: Date
  snapshotDirectory?: string
} = {}): Promise<BackupRestoreResult> {
  const root = path.resolve(options.root ?? imageDataRoot())
  const now = options.now ?? new Date()
  const resolvedZip = path.resolve(zipPath)
  let zipStat: Awaited<ReturnType<typeof fs.stat>>
  try {
    zipStat = await fs.stat(resolvedZip)
  } catch {
    throw new BackupError('备份文件不存在', 'missing-backup')
  }
  if (!zipStat.isFile()) throw new BackupError('备份文件不存在', 'missing-backup')
  const handle = await fs.open(resolvedZip, 'r')
  const staging = `${root}.restore-${randomUUID()}`
  let manifest: BackupManifest
  let restored = 0
  let skipped = 0
  try {
    const entries = await readCentralDirectory(handle, zipStat.size)
    const manifestEntry = entries.find(entry => entry.name === BACKUP_MANIFEST_FILE)
    if (manifestEntry === undefined) throw new BackupError('备份缺少清单文件', 'invalid-manifest')
    manifest = parseManifest(await readStoredEntry(handle, manifestEntry, zipStat.size, MAX_MANIFEST_BYTES))

    await fs.mkdir(staging, { recursive: true })
    for (const entry of entries) {
      if (entry.name.endsWith('/')) continue
      const relative = safeEntryName(entry.name)
      if (relative === BACKUP_MANIFEST_FILE) continue
      if (skippedOnRestore(relative)) { skipped += 1; continue }
      const destination = path.resolve(staging, ...relative.split('/'))
      if (destination !== staging && !destination.startsWith(`${staging}${path.sep}`)) {
        throw new BackupError(`备份包含不安全的路径：${entry.name}`, 'unsafe-path')
      }
      await fs.mkdir(path.dirname(destination), { recursive: true })
      await extractStoredEntry(handle, entry, zipStat.size, destination)
      restored += 1
    }
    await handle.close()

    let preRestoreBackup: string | undefined
    try {
      await fs.access(root)
      const snapshotDirectory = path.resolve(options.snapshotDirectory ?? path.dirname(root))
      await fs.mkdir(snapshotDirectory, { recursive: true })
      const snapshotPath = await uniquePath(snapshotDirectory, `dsh-imagegen-pre-restore-${backupStamp(now)}.zip`)
      const snapshot = await createBackupArchive({ root, scope: 'full', destinationPath: snapshotPath, now })
      preRestoreBackup = snapshot.path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }

    const previous = `${root}.pre-restore-${randomUUID()}`
    let movedPrevious = false
    try {
      await fs.mkdir(path.dirname(root), { recursive: true })
      try {
        await fs.rename(root, previous)
        movedPrevious = true
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      await fs.rename(staging, root)
    } catch (error) {
      if (movedPrevious) {
        await fs.rm(root, { recursive: true, force: true }).catch(() => undefined)
        await fs.rename(previous, root).catch(() => undefined)
      }
      throw error
    }
    if (movedPrevious) await fs.rm(previous, { recursive: true, force: true }).catch(() => undefined)

    return {
      restored,
      skipped,
      scope: manifest.scope,
      createdAt: manifest.createdAt,
      ...(preRestoreBackup === undefined ? {} : { preRestoreBackup }),
    }
  } finally {
    await handle.close().catch(() => undefined)
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** Resolve and restore a listed backup by source + file name. */
export async function restoreBackupSource(source: BackupSource, name: string, options: {
  root?: string
  now?: Date
  downloadDirectory?: string | null
} = {}): Promise<BackupRestoreResult> {
  const base = path.basename(name)
  if (base !== name || !BACKUP_FILE_NAME.test(base)) throw new BackupError('无效的备份文件名', 'invalid-name')
  const root = path.resolve(options.root ?? imageDataRoot())
  let directory: string | null
  if (source === 'download') {
    directory = options.downloadDirectory !== undefined
      ? options.downloadDirectory
      : (await downloadSaveDirectory()) ?? null
  } else {
    directory = path.join(root, 'backups')
  }
  if (directory === null) throw new BackupError('本机没有可用的备份目录', 'missing-backup')
  return await restoreBackupArchive(path.join(directory, base), { root, now: options.now })
}
