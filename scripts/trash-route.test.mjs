/**
 * HTTP contract for trash routes and monthly usage against the built plugin
 * bundle. DSH_HOME points the bundled stores at a temporary directory.
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-trash-routes-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')

after(async () => { await fs.rm(root, { recursive: true, force: true }) })

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function invoke(route, body) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    headers: { host: 'localhost:3000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    method: 'POST',
    url: route.path,
  })
  let status
  let content
  await route.handler(request, { writeHead(value) { status = value }, end(value) { content = value } })
  return { status, body: JSON.parse(content) }
}

function entry(id, overrides = {}) {
  return {
    id, createdAt: Date.now(), mode: 'text', model: 'model-default', prompt: `route prompt ${id}`,
    size: '', quality: '', detail: '', n: 1,
    images: [{ b64: PNG, mime: 'image/png' }],
    ...overrides,
  }
}

const routes = makeRoutes({
  settings: { describe: () => [], mutate: async () => {} },
  resolve: () => ({ apiUrl: '', apiKey: '' }),
})
const route = suffix => routes.find(route => route.path === `/api/dsh-imagegen/${suffix}` && route.kind === 'exact')

test('history trash routes list, restore and purge through the host bundle', async () => {
  const append = route('history/append')
  const remove = route('history/remove')
  const list = route('history/list')
  const trashList = route('trash/list')
  const trashRestore = route('trash/restore')
  const trashPurge = route('trash/purge')
  assert.ok(append && remove && list && trashList && trashRestore && trashPurge)

  assert.equal((await invoke(append, { entry: entry('route-trash-1') })).body.ok, true)
  assert.equal((await invoke(remove, { ids: ['route-trash-1'] })).body.ok, true)
  assert.equal((await invoke(list, {})).body.entries.some(item => item.id === 'route-trash-1'), false)

  const trashed = await invoke(trashList, {})
  assert.equal(trashed.body.ok, true)
  const row = trashed.body.entries.find(item => item.kind === 'history' && item.item.id === 'route-trash-1')
  assert.ok(row)
  assert.equal(row.item.images.length, 1)
  assert.ok(row.deletedAt > 0)

  const restored = await invoke(trashRestore, { kind: 'history', ids: ['route-trash-1'] })
  assert.equal(restored.body.ok, true)
  assert.deepEqual(restored.body.restored.map(item => item.id), ['route-trash-1'])
  assert.equal((await invoke(list, {})).body.entries.some(item => item.id === 'route-trash-1'), true)

  assert.equal((await invoke(remove, { ids: ['route-trash-1'] })).body.ok, true)
  const purged = await invoke(trashPurge, { kind: 'history', ids: ['route-trash-1'] })
  assert.equal(purged.body.ok, true)
  assert.equal(purged.body.entries.some(item => item.kind === 'history' && item.item.id === 'route-trash-1'), false)

  const bad = await invoke(trashRestore, { kind: 'history', ids: [] })
  assert.equal(bad.body.ok, false)
  assert.equal(bad.body.code, 'bad-request')
})

test('gallery trash routes restore by kind and empty the gallery trash', async () => {
  const append = route('gallery/append')
  const remove = route('gallery/remove')
  const list = route('gallery/list')
  const trashList = route('trash/list')
  const trashRestore = route('trash/restore')
  const trashEmpty = route('trash/empty')
  assert.ok(append && remove && list && trashList && trashRestore && trashEmpty)

  const appended = await invoke(append, { entry: entry('route-gal-1') })
  assert.equal(appended.body.ok, true)
  const galleryId = appended.body.entries.find(item => item.prompt === 'route prompt route-gal-1')?.id
  assert.ok(galleryId, 'the host assigns a fresh gallery id on append')
  assert.equal((await invoke(remove, { id: galleryId })).body.ok, true)
  const rows = (await invoke(list, {})).body.entries
  assert.equal(rows.some(item => item.id === galleryId), false)

  const trashed = await invoke(trashList, {})
  assert.ok(trashed.body.entries.some(item => item.kind === 'gallery' && item.item.id === galleryId))

  assert.equal((await invoke(trashRestore, { kind: 'gallery', ids: [galleryId] })).body.ok, true)
  assert.equal((await invoke(list, {})).body.entries.some(item => item.id === galleryId), true)

  assert.equal((await invoke(remove, { id: galleryId })).body.ok, true)
  const emptied = await invoke(trashEmpty, { kind: 'gallery' })
  assert.equal(emptied.body.ok, true)
  assert.equal(emptied.body.entries.some(item => item.kind === 'gallery'), false)

  const bad = await invoke(trashEmpty, {})
  assert.equal(bad.body.ok, false)
  assert.equal(bad.body.code, 'bad-request')
})

test('usage reports per-month runs and images for the cost panel', async () => {
  const append = route('history/append')
  assert.ok(append)
  const january = new Date(2026, 0, 15, 12).getTime()
  const february = new Date(2026, 1, 10, 12).getTime()
  await invoke(append, { entry: entry('usage-jan', { createdAt: january, model: 'usage-model-x' }) })
  await invoke(append, { entry: entry('usage-feb', { createdAt: february, model: 'usage-model-x' }) })

  const usage = routes.find(route => route.path === '/api/dsh-imagegen/usage')
  assert.ok(usage)
  const response = await invoke(usage, {})
  assert.equal(response.body.ok, true)
  const counters = response.body.usage
  assert.equal(counters.totals['usage-model-x'], 2)
  assert.equal(counters.imageTotals['usage-model-x'], 2)
  assert.equal(counters.months['2026-01'].totals['usage-model-x'], 1)
  assert.equal(counters.months['2026-01'].images['usage-model-x'], 1)
  assert.equal(counters.months['2026-02'].totals['usage-model-x'], 1)
  assert.equal(counters.months['2026-02'].images['usage-model-x'], 1)
})
