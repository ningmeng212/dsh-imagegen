import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  BACKUP_MANIFEST_FILE,
  BackupError,
  createBackupArchive,
  exportBackup,
  listBackupFiles,
  restoreBackupArchive,
  restoreBackupSource,
} from '../src/backup.ts'

async function tempDir(prefix) {
  return await fs.mkdtemp(path.join(os.tmpdir(), prefix))
}

async function write(root, relative, content) {
  const target = path.join(root, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, content)
}

function sampleRoot(root) {
  return write(root, 'images/a.png', Buffer.from('png-bytes'))
    .then(() => write(root, 'gallery/images/b.png', Buffer.from('gallery-bytes')))
    .then(() => write(root, 'index.json', JSON.stringify({ entries: [] })))
    .then(() => write(root, 'api-keys.json', JSON.stringify({ secret: true })))
    .then(() => write(root, 'remote-invites.json', JSON.stringify({ token: true })))
    .then(() => write(root, 'task-queue.json', JSON.stringify({ queued: [] })))
    .then(() => write(root, 'template-images/cache.png', Buffer.from('cache')))
    .then(() => write(root, 'templates/favorites.json', JSON.stringify({ favs: [] })))
    .then(() => write(root, 'templates/public-snapshot.json', JSON.stringify({ snapshot: true })))
    .then(() => write(root, '.tmp-partial', 'partial'))
}

test('createBackupArchive packs user files and skips secrets and caches', async () => {
  const work = await tempDir('dsh-backup-')
  const root = path.join(work, 'data')
  await sampleRoot(root)
  const destination = path.join(work, 'out.zip')
  const result = await createBackupArchive({ root, destinationPath: destination, now: new Date('2026-01-02T03:04:05Z') })
  assert.equal(result.path, destination)
  assert.ok(result.bytes > 0)
  assert.equal(result.manifest.format, 'dsh-imagegen-backup')
  assert.equal(result.manifest.scope, 'full')

  const raw = await fs.readFile(destination)
  const names = []
  let offset = 0
  while (offset + 30 < raw.length && raw.readUInt32LE(offset) === 0x04034b50) {
    const nameLength = raw.readUInt16LE(offset + 26)
    const extraLength = raw.readUInt16LE(offset + 28)
    const name = raw.subarray(offset + 30, offset + 30 + nameLength).toString('utf8')
    names.push(name)
    const dataStart = offset + 30 + nameLength + extraLength
    // data descriptor follows the stored data; find next signature from the next PK header.
    const next = raw.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), dataStart)
    offset = next === -1 ? raw.length : next
  }
  assert.ok(names.includes(BACKUP_MANIFEST_FILE))
  assert.ok(names.includes('images/a.png'))
  assert.ok(names.includes('index.json'))
  assert.ok(names.includes('templates/favorites.json'))
  for (const excluded of ['api-keys.json', 'remote-invites.json', 'task-queue.json', 'template-images/cache.png', '.tmp-partial']) {
    assert.ok(!names.includes(excluded), `${excluded} should be excluded`)
  }
})

test('meta backup skips image assets but keeps metadata', async () => {
  const work = await tempDir('dsh-backup-meta-')
  const root = path.join(work, 'data')
  await sampleRoot(root)
  const destination = path.join(work, 'meta.zip')
  await createBackupArchive({ root, scope: 'meta', destinationPath: destination })
  const raw = await fs.readFile(destination)
  assert.ok(raw.includes(Buffer.from('index.json')))
  assert.ok(!raw.includes(Buffer.from('images/a.png')))
})

test('exportBackup writes a named archive and listBackupFiles finds it', async () => {
  const work = await tempDir('dsh-backup-export-')
  const root = path.join(work, 'data')
  const downloads = path.join(work, 'downloads')
  await sampleRoot(root)
  const result = await exportBackup('full', { root, downloadDirectory: downloads, now: new Date('2026-01-02T03:04:05Z') })
  assert.equal(result.file.source, 'download')
  assert.match(result.file.name, /^dsh-imagegen-backup-/)
  const listed = await listBackupFiles({ root, downloadDirectory: downloads })
  assert.equal(listed.length, 1)
  assert.equal(listed[0].name, result.file.name)
})

test('restoreBackupArchive restores files and keeps a pre-restore snapshot', async () => {
  const work = await tempDir('dsh-backup-restore-')
  const root = path.join(work, 'data')
  const downloads = path.join(work, 'downloads')
  await sampleRoot(root)
  const exported = await exportBackup('full', { root, downloadDirectory: downloads, now: new Date('2026-01-02T03:04:05Z') })

  // Mutate current data after the backup.
  await write(root, 'images/a.png', Buffer.from('changed'))
  await write(root, 'images/new.png', Buffer.from('new-file'))
  const removed = path.join(root, 'gallery/images/b.png')
  await fs.rm(removed, { force: true })

  const result = await restoreBackupSource('download', exported.file.name, { root, downloadDirectory: downloads, now: new Date('2026-01-03T00:00:00Z') })
  assert.ok(result.restored > 0)
  assert.ok(result.preRestoreBackup !== undefined)
  assert.match(result.preRestoreBackup, /dsh-imagegen-pre-restore-/)

  const restoredA = await fs.readFile(path.join(root, 'images/a.png'))
  assert.equal(restoredA.toString(), 'png-bytes')
  assert.equal(await fs.readFile(removed, 'utf8'), 'gallery-bytes')
  await assert.rejects(fs.readFile(path.join(root, 'images/new.png')))
  // Secrets were never in the archive, so current secrets are not resurrected.
  await assert.rejects(fs.readFile(path.join(root, 'api-keys.json')))
})

test('restoreBackupArchive rejects a missing archive and restoreBackupSource rejects bad names', async () => {
  const work = await tempDir('dsh-backup-invalid-')
  const root = path.join(work, 'data')
  await fs.mkdir(root, { recursive: true })
  await assert.rejects(restoreBackupArchive(path.join(work, 'nope.zip'), { root }), (error) => error instanceof BackupError)
  await assert.rejects(restoreBackupSource('download', '../evil.zip', { root, downloadDirectory: work }), (error) => error instanceof BackupError)
  await assert.rejects(restoreBackupSource('internal', 'not-a-backup.txt', { root, downloadDirectory: work }), (error) => error instanceof BackupError)
})
