import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { computeStorageUsage } from '../src/storage-usage.ts'

const write = async (root, relative, content) => {
  const target = path.join(root, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, content)
}

test('storage usage groups files by feature and sums totals', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-storage-'))
  try {
    await write(root, 'images/history.png', Buffer.alloc(10))
    await write(root, 'refs/ref.png', Buffer.alloc(5))
    await write(root, 'index.json', '{}')
    await write(root, 'gallery/a.png', Buffer.alloc(7))
    await write(root, 'thumbs/a.webp', Buffer.alloc(3))
    await write(root, 'canvas/assets/img.png', Buffer.alloc(11))
    await write(root, 'templates/favorites.json', '[]')
    await write(root, 'prompts.json', '[]')
    await write(root, 'recipes.json', '[{}]')
    await write(root, 'other.bin', Buffer.alloc(2))
    const usage = await computeStorageUsage(root)
    const byId = Object.fromEntries(usage.categories.map(category => [category.id, category]))
    assert.equal(byId.history.bytes, 10 + 5 + 2)
    assert.equal(byId.history.files, 3)
    assert.equal(byId.gallery.bytes, 7)
    assert.equal(byId.thumbs.bytes, 3)
    assert.equal(byId.canvas.bytes, 11)
    assert.equal(byId.templates.bytes, 2)
    assert.equal(byId.prompts.bytes, 2)
    assert.equal(byId.recipes.bytes, 4)
    assert.equal(byId.other.bytes, 2)
    assert.equal(usage.categories.length, 8)
    assert.equal(usage.totalFiles, 10)
    assert.equal(usage.totalBytes, usage.categories.reduce((sum, category) => sum + category.bytes, 0))
    assert.equal(usage.root, root)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('storage usage reports zeroes for a missing directory', async () => {
  const root = path.join(os.tmpdir(), `dsh-imagegen-storage-missing-${Date.now()}-${Math.random()}`)
  const usage = await computeStorageUsage(root)
  assert.equal(usage.totalBytes, 0)
  assert.equal(usage.totalFiles, 0)
  assert.ok(usage.categories.every(category => category.bytes === 0 && category.files === 0))
})
