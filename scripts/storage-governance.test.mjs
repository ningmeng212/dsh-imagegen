import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { setImageDataRoot } from '../src/image-storage-path.ts'
import { cleanStorage, computeStorageAudit } from '../src/storage-governance.ts'

async function write(root, relative, content) {
  const target = path.join(root, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, content)
}

async function exists(root, relative) {
  try {
    await fs.access(path.join(root, relative))
    return true
  } catch {
    return false
  }
}

async function readJson(root, relative) {
  return JSON.parse(await fs.readFile(path.join(root, relative), 'utf8'))
}

/** Build a small self-consistent history/gallery store with active, trashed and orphan data. */
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-governance-'))
  const now = Date.UTC(2026, 0, 10)
  const old = now - 40 * 24 * 60 * 60 * 1000
  const recent = now - 5 * 24 * 60 * 60 * 1000
  const stored = (id, images, refs = []) => ({
    id,
    createdAt: 1,
    mode: 'text',
    model: 'test-model',
    prompt: 'test',
    size: '1024x1024',
    quality: 'high',
    detail: 'high',
    n: images.length,
    images: images.map(file => ({ file, mime: 'image/png' })),
    ...refs.length > 0 ? { refs: refs.map(file => ({ file, mime: 'image/png' })) } : {},
  })

  await write(root, 'index.json', JSON.stringify({ entries: [
    stored('h1', ['h1-0.png'], ['h1-ref-0.png']),
  ] }))
  await write(root, 'trash.json', JSON.stringify({ entries: [
    { deletedAt: old, entry: stored('h-old', ['h-old-0.png'], ['h-old-ref-0.png']) },
    { deletedAt: recent, entry: stored('h-new', ['h-new-0.png']) },
  ] }))
  await write(root, 'gallery/index.json', JSON.stringify({ entries: [
    stored('g1', ['g1-0.png']),
  ], folders: [] }))
  await write(root, 'gallery/trash.json', JSON.stringify({ entries: [
    { deletedAt: old, entry: stored('g-old', ['g-old-0.png']) },
    { deletedAt: recent, entry: stored('g-new', ['g-new-0.png']) },
  ] }))

  await write(root, 'images/h1-0.png', Buffer.alloc(10))
  await write(root, 'refs/h1-ref-0.png', Buffer.alloc(6))
  await write(root, 'gallery/images/g1-0.png', Buffer.alloc(8))
  await write(root, 'images/h-old-0.png', Buffer.alloc(12))
  await write(root, 'refs/h-old-ref-0.png', Buffer.alloc(5))
  await write(root, 'images/h-new-0.png', Buffer.alloc(9))
  await write(root, 'gallery/images/g-old-0.png', Buffer.alloc(11))
  await write(root, 'gallery/images/g-new-0.png', Buffer.alloc(4))

  await write(root, 'thumbs/h1-0.jpg', Buffer.alloc(3))
  await write(root, 'thumbs/h1-ref-0.jpg', Buffer.alloc(2))
  await write(root, 'thumbs/orphan-0.jpg', Buffer.alloc(3))
  await write(root, 'thumbs/h-old-0.jpg', Buffer.alloc(2))
  await write(root, 'thumbs/h-new-0.jpg', Buffer.alloc(2))
  await write(root, 'gallery/thumbs/g1-0.jpg', Buffer.alloc(4))
  await write(root, 'gallery/thumbs/g-old-0.jpg', Buffer.alloc(2))
  await write(root, 'gallery/thumbs/g-new-0.jpg', Buffer.alloc(1))

  // A stored-shape orphan plus a non-store file that must never be deleted.
  await write(root, 'images/orphan-0.png', Buffer.alloc(7))
  await write(root, 'images/keep-me.png', Buffer.alloc(2))

  return { root, now, old, recent }
}

async function removeFixture(root) {
  await fs.rm(root, { recursive: true, force: true })
}

test('storage audit reports trash age, thumbnails and orphans without deleting files', async () => {
  const { root, now, old } = await fixture()
  try {
    const audit = await computeStorageAudit(root, { now, expiredDays: 30 })
    assert.equal(audit.root, root)
    assert.equal(audit.generatedAt, now)
    assert.equal(audit.expiredDays, 30)
    assert.equal(audit.trash.history.entries, 2)
    assert.equal(audit.trash.history.files, 5)
    assert.equal(audit.trash.history.bytes, 30)
    assert.equal(audit.trash.history.expiredEntries, 1)
    assert.equal(audit.trash.history.expiredFiles, 3)
    assert.equal(audit.trash.history.expiredBytes, 19)
    assert.equal(audit.trash.history.oldestDeletedAt, old)
    assert.equal(audit.trash.gallery.entries, 2)
    assert.equal(audit.trash.gallery.files, 4)
    assert.equal(audit.trash.gallery.bytes, 18)
    assert.equal(audit.trash.gallery.expiredEntries, 1)
    assert.equal(audit.trash.gallery.expiredFiles, 2)
    assert.equal(audit.trash.gallery.expiredBytes, 13)
    assert.deepEqual(audit.thumbnails, { files: 8, bytes: 19 })
    assert.deepEqual(audit.orphans, { files: 2, bytes: 10 })
    assert.equal(await exists(root, 'images/orphan-0.png'), true)
    assert.equal(await exists(root, 'images/h-old-0.png'), true)
    assert.equal(await exists(root, 'thumbs/h1-0.jpg'), true)
  } finally {
    await removeFixture(root)
  }
})

test('cleaning thumbnails removes only cached thumbnails', async () => {
  const { root, now } = await fixture()
  setImageDataRoot(root)
  try {
    const result = await cleanStorage('thumbs', { now })
    assert.equal(result.action, 'thumbs')
    assert.equal(result.removedFiles, 8)
    assert.equal(result.freedBytes, 19)
    assert.equal(result.purgedEntries, 0)
    assert.equal(result.usage.categories.find(category => category.id === 'thumbs').bytes, 0)
    assert.equal(await exists(root, 'thumbs/h1-0.jpg'), false)
    assert.equal(await exists(root, 'gallery/thumbs/g1-0.jpg'), false)
    assert.equal(await exists(root, 'images/h1-0.png'), true)
    assert.equal(await exists(root, 'images/orphan-0.png'), true)
    assert.equal(await exists(root, 'index.json'), true)
    assert.equal(await exists(root, 'trash.json'), true)
  } finally {
    await removeFixture(root)
  }
})

test('cleaning orphans keeps active, trashed and non-store files', async () => {
  const { root, now } = await fixture()
  setImageDataRoot(root)
  try {
    const result = await cleanStorage('orphans', { now })
    assert.equal(result.action, 'orphans')
    assert.equal(result.removedFiles, 2)
    assert.equal(result.freedBytes, 10)
    assert.equal(result.purgedEntries, 0)
    assert.equal(await exists(root, 'images/orphan-0.png'), false)
    assert.equal(await exists(root, 'thumbs/orphan-0.jpg'), false)
    assert.equal(await exists(root, 'images/h1-0.png'), true)
    assert.equal(await exists(root, 'refs/h1-ref-0.png'), true)
    assert.equal(await exists(root, 'images/h-old-0.png'), true)
    assert.equal(await exists(root, 'gallery/images/g-new-0.png'), true)
    assert.equal(await exists(root, 'images/keep-me.png'), true)
  } finally {
    await removeFixture(root)
  }
})

test('trash cleanup purges only expired history and gallery records', async () => {
  const { root, now } = await fixture()
  setImageDataRoot(root)
  try {
    const result = await cleanStorage('trash', { now, days: 30 })
    assert.equal(result.action, 'trash')
    assert.equal(result.purgedEntries, 2)
    assert.equal(result.removedFiles, 5)
    assert.equal(result.freedBytes, 32)
    assert.equal(await exists(root, 'images/h-old-0.png'), false)
    assert.equal(await exists(root, 'refs/h-old-ref-0.png'), false)
    assert.equal(await exists(root, 'thumbs/h-old-0.jpg'), false)
    assert.equal(await exists(root, 'gallery/images/g-old-0.png'), false)
    assert.equal(await exists(root, 'gallery/thumbs/g-old-0.jpg'), false)
    assert.equal(await exists(root, 'images/h-new-0.png'), true)
    assert.equal(await exists(root, 'gallery/images/g-new-0.png'), true)
    assert.equal(await exists(root, 'images/h1-0.png'), true)
    assert.deepEqual((await readJson(root, 'trash.json')).entries.map(record => record.entry.id), ['h-new'])
    assert.deepEqual((await readJson(root, 'gallery/trash.json')).entries.map(record => record.entry.id), ['g-new'])
    const audit = await computeStorageAudit(root, { now, expiredDays: 30 })
    assert.equal(audit.trash.history.expiredEntries, 0)
    assert.equal(audit.trash.gallery.expiredEntries, 0)
  } finally {
    await removeFixture(root)
  }
})

test('invalid metadata blocks cleanup and invalid retention is rejected', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-governance-corrupt-'))
  setImageDataRoot(root)
  try {
    await write(root, 'index.json', JSON.stringify({ entries: 'not-an-array' }))
    await write(root, 'images/orphan-0.png', Buffer.alloc(4))
    await assert.rejects(() => computeStorageAudit(root), /Storage history index .* is invalid; nothing was deleted\./)
    await assert.rejects(() => cleanStorage('orphans', { now: Date.now() }), /Storage history index .* is invalid; nothing was deleted\./)
    assert.equal(await exists(root, 'images/orphan-0.png'), true)
    await assert.rejects(() => cleanStorage('trash', { days: 0 }), /days must be an integer/)
    await assert.rejects(() => cleanStorage('trash', { days: 5000 }), /days must be an integer/)
    await assert.rejects(() => computeStorageAudit(root, { expiredDays: 1.5 }), /days must be an integer/)
  } finally {
    await removeFixture(root)
  }
})

test('concurrent orphan cleanups are serialized', async () => {
  const { root, now } = await fixture()
  setImageDataRoot(root)
  try {
    const [first, second] = await Promise.all([
      cleanStorage('orphans', { now }),
      cleanStorage('orphans', { now }),
    ])
    assert.deepEqual([first.removedFiles, second.removedFiles].sort((a, b) => a - b), [0, 2])
    assert.equal(await exists(root, 'images/orphan-0.png'), false)
    assert.equal(await exists(root, 'images/h1-0.png'), true)
  } finally {
    await removeFixture(root)
  }
})
