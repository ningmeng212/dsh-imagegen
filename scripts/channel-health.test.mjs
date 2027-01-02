import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'
import { ChannelHealthStore, CHANNEL_HEALTH_RECENT, CHANNEL_HEALTH_WINDOW } from '../src/channel-health.ts'
import { CHANNEL_HEALTH_API } from '../src/protocol.ts'
import { ImageGenerationRuntime, makeRoutes } from '../lib/index.js'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const request = { mode: 'text', model: 'gpt-image-2', prompt: 'a cat', size: '1:1', quality: 'auto', n: 1, detail: '' }
const channel = { id: 'health-test', preset: '', name: 'Health Test', apiUrl: 'https://example.test/v1', apiKey: 'test-key', apiUrlFull: false, models: [] }

test('channel health store summarizes rate, latency and last error', () => {
  const store = new ChannelHealthStore()
  assert.deepEqual(store.snapshot(['a'])[0], {
    channelId: 'a', total: 0, success: 0, failed: 0, successRate: null, avgMs: null,
    lastMs: null, lastAt: null, lastOk: null, lastError: null, recent: [],
  })
  store.record('a', { ok: true, durationMs: 200, at: 10 })
  store.record('a', { ok: false, durationMs: 600, error: 'boom', at: 20 })
  store.record('a', { ok: true, durationMs: 400, at: 30 })
  const [row] = store.snapshot(['a'])
  assert.equal(row.total, 3)
  assert.equal(row.success, 2)
  assert.equal(row.failed, 1)
  assert.equal(row.successRate, 2 / 3)
  assert.equal(row.avgMs, 400)
  assert.equal(row.lastMs, 400)
  assert.equal(row.lastAt, 30)
  assert.equal(row.lastOk, true)
  assert.equal(row.lastError, null)
  assert.deepEqual(row.recent, [true, false, true])
})

test('channel health store bounds history, truncates errors and keeps requested order', () => {
  const store = new ChannelHealthStore(3)
  for (let index = 0; index < CHANNEL_HEALTH_WINDOW + 5; index += 1) {
    store.record('a', { ok: index % 2 === 0, durationMs: index, at: index, ...(index % 2 === 0 ? {} : { error: 'x'.repeat(400) }) })
  }
  store.record('stale', { ok: true, durationMs: 1, at: 1 })
  const rows = store.snapshot(['a'])
  assert.equal(rows[0].total, 3)
  assert.equal(rows[0].recent.length, Math.min(3, CHANNEL_HEALTH_RECENT))
  assert.equal(rows[1].channelId, 'stale')
  assert.equal(rows[1].total, 1)

  const small = new ChannelHealthStore(30)
  for (let index = 0; index < 25; index += 1) small.record('b', { ok: false, durationMs: 1, error: 'y'.repeat(400), at: index })
  const summary = small.snapshot(['b'])[0]
  assert.equal(summary.total, 25)
  assert.equal(summary.recent.length, CHANNEL_HEALTH_RECENT)
  assert.equal(summary.lastError.length, 240)

  store.reset('a')
  assert.equal(store.snapshot(['a'])[0].total, 0)
  store.reset()
  assert.deepEqual(store.snapshot(), [])

  const defaults = new ChannelHealthStore()
  defaults.record('', { ok: true, durationMs: 50, at: 1 })
  assert.equal(defaults.snapshot(['default'])[0].total, 1)
})

test('runtime records per-channel outcomes and the health route reports them', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1
    if (calls === 1) return Response.json({ data: [{ b64_json: png }] })
    throw new Error('network down')
  })
  const resolveChannels = () => ({ channels: [channel], defaultChannelId: channel.id })
  const runtime = new ImageGenerationRuntime(resolveChannels, { append: async () => [] })
  const ok = await runtime.run(request)
  assert.equal(ok.images.length, 1)
  await assert.rejects(() => runtime.run(request))
  const [summary] = runtime.health.snapshot([channel.id])
  assert.equal(summary.total, 2)
  assert.equal(summary.success, 1)
  assert.equal(summary.failed, 1)
  assert.equal(summary.lastOk, false)
  assert.equal(typeof summary.lastError, 'string')
  assert.equal(summary.lastError.length > 0, true)

  const routes = makeRoutes({
    settings: { describe: () => [], mutate: async () => {} },
    resolve: () => ({ apiUrl: '', apiKey: '' }),
    resolveChannels,
    runtime,
  })
  const route = routes.find(item => item.path === CHANNEL_HEALTH_API && item.kind === 'exact')
  assert.ok(route)
  let status
  let content
  const req = Object.assign(Readable.from([]), {
    headers: { host: 'localhost:3000' },
    socket: { remoteAddress: '127.0.0.1' },
    method: 'GET',
    url: CHANNEL_HEALTH_API,
  })
  await route.handler(req, { writeHead(value) { status = value }, end(value) { content = value } })
  assert.equal(status, 200)
  const body = JSON.parse(content)
  assert.equal(body.ok, true)
  assert.equal(body.channels[0].channelId, channel.id)
  assert.equal(body.channels[0].total, 2)
})
