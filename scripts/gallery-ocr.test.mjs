import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { GALLERY_API, GALLERY_OCR_TEXT_LIMIT } from '../src/protocol.ts'
import {
  appendGallery, listGalleryContents, normalizedOcrText, updateGalleryOcr,
} from '../src/gallery-store.ts'
import { setImageDataRoot } from '../src/image-storage-path.ts'
import { makeRoutes } from '../lib/index.js'

const asset = (id, extra = {}) => ({
  id, createdAt: 1, mode: 'text', model: 'model', prompt: id, size: '1:1', quality: '', detail: '', n: 1,
  images: [{ b64: Buffer.from(id).toString('base64'), mime: 'image/png' }],
  ...extra,
})

test('normalizedOcrText collapses whitespace, trims and bounds length', () => {
  assert.equal(normalizedOcrText(undefined), undefined)
  assert.equal(normalizedOcrText(''), undefined)
  assert.equal(normalizedOcrText('  \n\t '), undefined)
  assert.equal(normalizedOcrText('  Hello\n\n  World\t!  '), 'Hello World !')
  assert.equal(normalizedOcrText('a'.repeat(GALLERY_OCR_TEXT_LIMIT + 50)).length, GALLERY_OCR_TEXT_LIMIT)
})

test('gallery OCR text persists, can be cleared, and rejects missing entries', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'dsh-gallery-ocr-'))
  setImageDataRoot(root)
  t.after(async () => { setImageDataRoot(undefined); await rm(root, { recursive: true, force: true }) })
  const indexPath = path.join(root, 'gallery', 'index.json')

  await appendGallery(asset('with-ocr', { ocrText: '  first\n line  ' }))
  let entry = (await listGalleryContents()).entries.find(item => item.id === 'with-ocr')
  assert.equal(entry.ocrText, 'first line')

  const updated = await updateGalleryOcr('with-ocr', '第二行  文字\nmore')
  assert.equal(updated.find(item => item.id === 'with-ocr').ocrText, '第二行 文字 more')
  let disk = JSON.parse(await readFile(indexPath, 'utf8'))
  assert.equal(disk.entries.find(item => item.id === 'with-ocr').ocrText, '第二行 文字 more')

  const cleared = await updateGalleryOcr('with-ocr', '   ')
  assert.equal(cleared.find(item => item.id === 'with-ocr').ocrText, undefined)
  assert.equal('ocrText' in cleared.find(item => item.id === 'with-ocr'), false)
  disk = JSON.parse(await readFile(indexPath, 'utf8'))
  assert.equal('ocrText' in disk.entries.find(item => item.id === 'with-ocr'), false)

  await assert.rejects(updateGalleryOcr('missing', 'text'), { code: 'gallery-entry-missing' })

  let saved = ''
  const entries = [{ ...asset('route-ocr'), ocrText: '' }]
  const routes = makeRoutes({
    settings: { describe: () => [], mutate: async () => {} },
    resolve: () => ({ apiUrl: '', apiKey: '' }),
    resolveChannels: () => ({ channels: [], defaultChannelId: '' }),
    gallery: {
      list: async () => entries,
      append: async () => ({ entries, added: true }),
      remove: async () => entries,
      clear: async () => [],
      updateOcr: async (id, text) => {
        saved = text
        const entry = entries.find(item => item.id === id)
        if (entry === undefined) throw new Error('missing')
        entry.ocrText = normalizedOcrText(text)
        return entries
      },
      readImage: async () => undefined,
    },
  })
  const route = routes.find(item => item.path === GALLERY_API.ocr && item.kind === 'exact')
  assert.ok(route)

  let status
  let content
  const call = async (body) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      headers: { host: 'localhost:3000' },
      socket: { remoteAddress: '127.0.0.1' },
      method: 'POST',
      url: GALLERY_API.ocr,
    })
    let buffer
    await route.handler(req, {
      writeHead(value) { status = value },
      end(value) { buffer = value; content = value },
    })
    return { status, body: JSON.parse(content) }
  }

  const ok = await call({ id: 'route-ocr', text: '图片上的\n文字' })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(saved, '图片上的\n文字')
  assert.equal(ok.body.entries.find(item => item.id === 'route-ocr').ocrText, '图片上的 文字')

  const bad = await call({ id: '', text: 'x' })
  assert.equal(bad.status, 200)
  assert.equal(bad.body.ok, false)
  assert.equal(bad.body.code, 'bad-request')
})
