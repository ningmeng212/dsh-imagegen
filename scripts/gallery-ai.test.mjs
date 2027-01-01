import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'
import { parseModelTags, mergeGalleryTags } from '../src/gallery-tags.ts'
import { dhashFromRgba, hammingDistance, galleryHashCacheKey, readDhashCache, writeDhashCache, rankSimilarImages, SIMILAR_CACHE_KEY, DHASH_WIDTH, DHASH_HEIGHT } from '../src/client/image-similarity.ts'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-gallery-ai-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')

after(async () => { await fs.rm(root, { recursive: true, force: true }) })

test('parseModelTags normalizes punctuation, bullets and duplicates', () => {
  assert.deepEqual(parseModelTags('猫, 狗、蓝色；#日落\n- 猫'), ['猫', '狗', '蓝色', '日落'])
  assert.deepEqual(parseModelTags('1. Ocean breeze\n2. Sunset\n3. beach'), ['Ocean breeze', 'Sunset', 'beach'])
  assert.deepEqual(parseModelTags('#日落, 「猫」'), ['日落', '猫'])
  assert.deepEqual(parseModelTags('  '), [])
  assert.equal(parseModelTags('a,b,c,d,e,f,g,h,i,j').length, 8)
})

test('mergeGalleryTags keeps existing tags first and caps the result', () => {
  assert.deepEqual(mergeGalleryTags(['猫', '蓝色'], ['蓝色', '夜景']), ['猫', '蓝色', '夜景'])
  assert.equal(mergeGalleryTags(['a', 'b'], Array.from({ length: 30 }, (_, index) => `tag-${index}`)).length, 20)
})

test('dhash keeps the same hash across scaled input and separates different images', () => {
  const width = DHASH_WIDTH
  const height = DHASH_HEIGHT
  const gradient = new Uint8ClampedArray(width * height * 4)
  const inverse = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4
      const value = x * 28
      gradient[offset] = value; gradient[offset + 1] = value; gradient[offset + 2] = value; gradient[offset + 3] = 255
      inverse[offset] = 255 - value; inverse[offset + 1] = 255 - value; inverse[offset + 2] = 255 - value; inverse[offset + 3] = 255
    }
  }
  const a = dhashFromRgba(gradient, width, height)
  const b = dhashFromRgba(inverse, width, height)
  assert.match(a, /^[0-9a-f]{16}$/)
  assert.equal(hammingDistance(a, a), 0)
  assert.ok(hammingDistance(a, b) > 0)
  assert.equal(hammingDistance(a, 'not-a-hash'), 64)
})

test('rankSimilarImages puts near matches ahead and falls back to nearest', () => {
  const target = '0000000000000000'
  const near = '00000000000000ff'
  const far = 'ffffffffffffffff'
  const ranked = rankSimilarImages(target, [
    { id: 'far', hash: far },
    { id: 'near', hash: near },
    { id: 'self', hash: target },
  ])
  assert.deepEqual(ranked, ['self', 'near'])
  const fallback = rankSimilarImages(target, [
    { id: 'far', hash: far },
    { id: 'self', hash: target },
  ])
  assert.deepEqual(fallback, ['self', 'far'])
  const thresholded = rankSimilarImages(target, [
    { id: 'far', hash: far },
    { id: 'near', hash: near },
    { id: 'self', hash: target },
  ], { threshold: 8 })
  assert.deepEqual(thresholded, ['self', 'near'])
  const limited = rankSimilarImages(target, [{ id: 'self', hash: target }, { id: 'far', hash: far }], { maxResults: 1 })
  assert.deepEqual(limited, ['self'])
})

test('dhash cache round-trips through injected storage and ignores bad entries', () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  writeDhashCache({ a: '0123456789abcdef', bad: 'oops' }, storage)
  assert.equal(values.has(SIMILAR_CACHE_KEY), true)
  storage.setItem(SIMILAR_CACHE_KEY, JSON.stringify({ a: '0123456789abcdef', bad: 'oops', odd: 3 }))
  assert.deepEqual(readDhashCache(storage), { a: '0123456789abcdef' })
  assert.deepEqual(readDhashCache({ getItem: () => '{', setItem: () => {} }), {})
  assert.equal(galleryHashCacheKey('id1', { url: '/image/x.png' }), 'id1:/image/x.png')
  assert.equal(galleryHashCacheKey('id1', { url: '/image/x.png', thumbUrl: '/thumb/x.jpg' }), 'id1:/thumb/x.jpg')
})

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function invoke(route, body) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    headers: { host: 'localhost:3000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    method: 'POST',
    url: route.path,
  })
  let status
  let content
  return route.handler(request, { writeHead(value) { status = value }, end(value) { content = value } })
    .then(() => ({ status, body: JSON.parse(content) }))
}

test('organize route suggests tags through the host vision hook and keeps existing tags', async () => {
  const calls = []
  const routes = makeRoutes({
    settings: { describe: () => [], mutate: async () => {} },
    resolve: () => ({ apiUrl: '', apiKey: '' }),
    skills: {
      list: async () => ({ skills: [] }),
      run: async () => { throw new Error('unused') },
      task: () => undefined,
      tasksOfCanvas: () => [],
      cancel: async () => false,
      tagImages: async ({ images, language }) => {
        calls.push({ images, language })
        if (language === 'en') throw new Error('vision offline')
        return ['猫', '蓝色', '猫']
      },
    },
  })
  const route = suffix => routes.find(item => item.path === `/api/dsh-imagegen/${suffix}` && item.kind === 'exact')
  const appended = await invoke(route('gallery/append'), {
    entry: {
      id: 'cat-entry',
      createdAt: 1, mode: 'text', model: 'model', prompt: 'cat', size: '1:1', quality: '', detail: '', n: 1,
      images: [{ b64: Buffer.from(PNG, 'base64').toString('base64'), mime: 'image/png' }],
    },
    placement: { folderId: null, tags: ['已有'] },
  })
  assert.equal(appended.body.ok, true)
  const id = appended.body.entries[0].id
  assert.equal(appended.body.entries[0].images[0].url.endsWith('-0.png'), true)

  const result = await invoke(route('gallery/ai-organize'), { ids: [id], language: 'zh' })
  assert.equal(result.body.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].images[0].mime, 'image/png')
  assert.equal(Buffer.isBuffer(calls[0].images[0].data), true)
  assert.deepEqual(result.body.updated, [{ id, tags: ['已有', '猫', '蓝色'] }])
  assert.deepEqual(result.body.failed, [])
  assert.deepEqual(result.body.entries[0].tags, ['已有', '猫', '蓝色'])

  const failed = await invoke(route('gallery/ai-organize'), { ids: [id], language: 'en' })
  assert.equal(failed.body.ok, true)
  assert.deepEqual(failed.body.updated, [])
  assert.equal(failed.body.failed[0].message, 'vision offline')

  const empty = await invoke(route('gallery/ai-organize'), { ids: [] })
  assert.equal(empty.body.ok, false)
  assert.equal(empty.body.code, 'bad-request')
  const tooMany = await invoke(route('gallery/ai-organize'), { ids: ['1', '2', '3', '4', '5', '6', '7'] })
  assert.equal(tooMany.body.ok, false)
  assert.equal(tooMany.body.code, 'bad-request')
})
