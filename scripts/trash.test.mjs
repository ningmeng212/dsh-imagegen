import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { setImageDataRoot } from '../src/image-storage-path.ts'
import {
  appendHistory, clearHistory, emptyHistoryTrash, listHistory, listHistoryTrash, purgeHistory,
  removeHistory, restoreHistory,
} from '../src/history-store.ts'
import {
  appendGallery, emptyGalleryTrash, listGallery, listGalleryTrash, purgeGallery,
  removeGallery, restoreGallery,
} from '../src/gallery-store.ts'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function rootOf(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-imagegen-trash-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  setImageDataRoot(root)
  return root
}

function input(id, overrides = {}) {
  return {
    id, createdAt: Date.now(), mode: 'text', model: 'image-model', prompt: `prompt ${id}`,
    size: '', quality: '', detail: '', n: 1,
    images: [{ b64: PNG, mime: 'image/png' }],
    ...overrides,
  }
}

test('history delete moves an entry and its file into the trash until restore or purge', async t => {
  const root = rootOf(t)
  await appendHistory(input('hist-1'))
  const file = path.join(root, 'images', 'hist-1-0.png')
  assert.ok(existsSync(file))

  await removeHistory('hist-1')
  assert.deepEqual(await listHistory(), [])
  assert.ok(existsSync(file), 'soft delete must keep the image bytes')
  const trash = await listHistoryTrash()
  assert.equal(trash.length, 1)
  assert.equal(trash[0].kind, 'history')
  assert.equal(trash[0].item.id, 'hist-1')
  assert.ok(trash[0].deletedAt > 0)
  assert.ok(trash[0].item.images[0].url.includes('/history/image/hist-1-0.png'))

  const restored = await restoreHistory(['hist-1'])
  assert.deepEqual(restored.map(entry => entry.id), ['hist-1'])
  assert.deepEqual(await listHistoryTrash(), [])
  assert.ok(existsSync(file))

  await removeHistory('hist-1')
  await purgeHistory(['hist-1'])
  assert.equal(existsSync(file), false, 'purge removes the image bytes')
  assert.deepEqual(await listHistoryTrash(), [])
})

test('history clear keeps files in the trash until the trash is emptied', async t => {
  const root = rootOf(t)
  await appendHistory(input('hist-a'))
  await appendHistory(input('hist-b'))
  const files = ['hist-a-0.png', 'hist-b-0.png'].map(name => path.join(root, 'images', name))

  assert.deepEqual(await clearHistory(), [])
  assert.deepEqual(await listHistory(), [])
  assert.equal((await listHistoryTrash()).length, 2)
  assert.ok(files.every(existsSync))

  await emptyHistoryTrash()
  assert.deepEqual(await listHistoryTrash(), [])
  assert.equal(files.some(existsSync), false)
})

test('gallery delete uses the same trash flow with gallery kind', async t => {
  const root = rootOf(t)
  const appended = await appendGallery(input('gal-1'))
  assert.equal(appended.added, true)
  const file = path.join(root, 'gallery', 'images', 'gal-1-0.png')
  assert.ok(existsSync(file))

  await removeGallery('gal-1')
  assert.deepEqual(await listGallery(), [])
  assert.ok(existsSync(file))
  const trash = await listGalleryTrash()
  assert.equal(trash.length, 1)
  assert.equal(trash[0].kind, 'gallery')
  assert.equal(trash[0].item.id, 'gal-1')
  assert.ok(trash[0].item.images[0].url.includes('/gallery/image/gal-1-0.png'))

  await restoreGallery(['gal-1'])
  assert.deepEqual((await listGallery()).map(entry => entry.id), ['gal-1'])
  assert.deepEqual(await listGalleryTrash(), [])

  await removeGallery('gal-1')
  await purgeGallery(['gal-1'])
  assert.equal(existsSync(file), false)
  assert.deepEqual(await listGalleryTrash(), [])
})

test('gallery clear keeps images in the trash until empty', async t => {
  const root = rootOf(t)
  await appendGallery(input('gal-a'))
  const file = path.join(root, 'gallery', 'images', 'gal-a-0.png')
  const { clearGallery } = await import('../src/gallery-store.ts')
  await clearGallery()
  assert.deepEqual(await listGallery(), [])
  assert.equal((await listGalleryTrash()).length, 1)
  assert.ok(existsSync(file))
  await emptyGalleryTrash()
  assert.deepEqual(await listGalleryTrash(), [])
  assert.equal(existsSync(file), false)
})

test('a corrupt history trash file is reported and preserved', async t => {
  const root = rootOf(t)
  writeFileSync(path.join(root, 'trash.json'), '{ broken')
  await assert.rejects(listHistoryTrash(), /History trash is invalid/)
  assert.equal(readFileSync(path.join(root, 'trash.json'), 'utf8'), '{ broken')
})
