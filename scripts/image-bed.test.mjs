import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  ImageBedError,
  IMAGE_BED_MAX_BYTES,
  IMAGE_BED_MAX_ITEMS,
  imageBedImageUrl,
  listImageBedImages,
  normalizeImageBedBaseUrl,
  publishImageBedImage,
  readImageBedImage,
  revokeImageBedImage,
} from '../src/image-bed.ts'
import { IMAGE_BED_API } from '../src/protocol.ts'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

async function tempRoot(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-bed-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  return root
}

test('publish stores bytes, index and a tokenized record', async (t) => {
  const root = await tempRoot(t)
  const record = await publishImageBedImage({ data: PNG, mime: 'image/png', title: '  Cat  ' }, root)
  assert.match(record.token, /^[A-Za-z0-9_-]{16,64}$/)
  assert.equal(record.mime, 'image/png')
  assert.equal(record.size, PNG.byteLength)
  assert.equal(record.views, 0)
  assert.equal(record.title, 'Cat')
  const stored = await fs.readFile(path.join(root, 'image-bed', `${record.token}.png`))
  assert.deepEqual(stored, PNG)
  const index = JSON.parse(await fs.readFile(path.join(root, 'image-bed', 'index.json'), 'utf8'))
  assert.equal(index.version, 1)
  assert.equal(index.records[0].token, record.token)
  const listed = await listImageBedImages(root)
  assert.deepEqual(listed.map(item => item.token), [record.token])
})

test('list includes every published record and read increments views', async (t) => {
  const root = await tempRoot(t)
  const first = await publishImageBedImage({ data: PNG, mime: 'image/png' }, root)
  const second = await publishImageBedImage({ data: PNG, mime: 'image/png', title: 'Second' }, root)
  const listed = await listImageBedImages(root)
  assert.deepEqual(new Set(listed.map(item => item.token)), new Set([first.token, second.token]))
  const found = await readImageBedImage(second.token, root)
  assert.ok(found)
  assert.equal(found.record.views, 1)
  assert.deepEqual(found.data, PNG)
  assert.equal((await readImageBedImage(second.token, root)).record.views, 2)
  assert.equal((await listImageBedImages(root)).find(item => item.token === second.token).views, 2)
  assert.equal(await readImageBedImage('not-a-known-token-1234', root), undefined)
  assert.equal(await readImageBedImage('short', root), undefined)
})

test('read returns undefined when the stored file is missing', async (t) => {
  const root = await tempRoot(t)
  const record = await publishImageBedImage({ data: PNG, mime: 'image/png' }, root)
  await fs.rm(path.join(root, 'image-bed', `${record.token}.png`))
  assert.equal(await readImageBedImage(record.token, root), undefined)
})

test('revoke removes record and bytes and is idempotent', async (t) => {
  const root = await tempRoot(t)
  const record = await publishImageBedImage({ data: PNG, mime: 'image/png' }, root)
  assert.equal(await revokeImageBedImage(record.token, root), true)
  assert.equal(await revokeImageBedImage(record.token, root), false)
  await assert.rejects(fs.readFile(path.join(root, 'image-bed', `${record.token}.png`)), { code: 'ENOENT' })
  assert.deepEqual(await listImageBedImages(root), [])
  assert.equal(await readImageBedImage(record.token, root), undefined)
})

test('publish rejects invalid input and full storage', async (t) => {
  const root = await tempRoot(t)
  await assert.rejects(publishImageBedImage({ data: PNG, mime: 'image/svg+xml' }, root), (error) => {
    assert.ok(error instanceof ImageBedError)
    assert.equal(error.code, 'image-bed-unsupported-type')
    return true
  })
  await assert.rejects(publishImageBedImage({ data: Buffer.alloc(0), mime: 'image/png' }, root), { code: 'image-bed-empty' })
  await assert.rejects(
    publishImageBedImage({ data: Buffer.alloc(IMAGE_BED_MAX_BYTES + 1), mime: 'image/png' }, root),
    { code: 'image-bed-too-large' },
  )
  const records = Array.from({ length: IMAGE_BED_MAX_ITEMS }, (_, index) => ({
    token: `token-${String(index).padStart(12, '0')}`,
    createdAt: index,
    mime: 'image/png',
    size: 1,
    views: 0,
  }))
  await fs.mkdir(path.join(root, 'image-bed'), { recursive: true })
  await fs.writeFile(path.join(root, 'image-bed', 'index.json'), JSON.stringify({ version: 1, records }), 'utf8')
  await assert.rejects(publishImageBedImage({ data: PNG, mime: 'image/png' }, root), { code: 'image-bed-full' })
})

test('corrupt index falls back to empty list', async (t) => {
  const root = await tempRoot(t)
  await fs.mkdir(path.join(root, 'image-bed'), { recursive: true })
  await fs.writeFile(path.join(root, 'image-bed', 'index.json'), '{bad json', 'utf8')
  assert.deepEqual(await listImageBedImages(root), [])
})

test('public base URL and image URL helpers', () => {
  assert.equal(normalizeImageBedBaseUrl('https://example.com/'), 'https://example.com')
  assert.equal(normalizeImageBedBaseUrl(' https://example.com/dsh/ '), 'https://example.com/dsh')
  assert.equal(normalizeImageBedBaseUrl('http://localhost:3080'), 'http://localhost:3080')
  assert.equal(normalizeImageBedBaseUrl('ftp://example.com'), '')
  assert.equal(normalizeImageBedBaseUrl('https://user:pass@example.com'), '')
  assert.equal(normalizeImageBedBaseUrl('https://example.com/?a=1'), '')
  assert.equal(normalizeImageBedBaseUrl(undefined), '')
  assert.equal(
    imageBedImageUrl('https://example.com/dsh/', 'token-abcdefghijklmnop'),
    `https://example.com/dsh${IMAGE_BED_API.image}/token-abcdefghijklmnop`,
  )
})
