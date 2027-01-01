import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { appendGallery, listGalleryContents, updateGalleryVisibility } from '../src/gallery-store.ts'
import { setImageDataRoot } from '../src/image-storage-path.ts'

const asset = id => ({
  id, createdAt: 1, mode: 'text', model: 'model', prompt: id, size: '1:1', quality: '', detail: '', n: 1,
  images: [{ b64: Buffer.from(id).toString('base64'), mime: 'image/png' }],
})

test('hiding and showing a gallery entry persists guestVisible', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-gallery-visibility-'))
  setImageDataRoot(root)
  t.after(async () => { setImageDataRoot(undefined); await rm(root, { recursive: true, force: true }) })
  const indexPath = path.join(root, 'gallery', 'index.json')
  await appendGallery(asset('visible'))
  await appendGallery(asset('hidden'))

  const hidden = await updateGalleryVisibility('hidden', false)
  assert.equal(hidden.find(entry => entry.id === 'hidden').guestVisible, false)
  assert.equal(hidden.find(entry => entry.id === 'visible').guestVisible, undefined)
  const disk = JSON.parse(await readFile(indexPath, 'utf8'))
  assert.equal(disk.entries.find(entry => entry.id === 'hidden').guestVisible, false)
  assert.equal('guestVisible' in disk.entries.find(entry => entry.id === 'visible'), false)
  assert.equal((await listGalleryContents()).entries.find(entry => entry.id === 'hidden').guestVisible, false)

  const shown = await updateGalleryVisibility('hidden', true)
  assert.equal(shown.find(entry => entry.id === 'hidden').guestVisible, undefined)
  const afterDisk = JSON.parse(await readFile(indexPath, 'utf8'))
  assert.equal('guestVisible' in afterDisk.entries.find(entry => entry.id === 'hidden'), false)

  await assert.rejects(updateGalleryVisibility('missing', false), { code: 'gallery-entry-missing' })
})
