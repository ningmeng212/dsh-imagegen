import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-cache-'))
process.env.DSH_HOME = root
const { ImageGenerationRuntime, generationCacheKey } = await import('../lib/index.js')
const { listHistory, readHistoryImage } = await import('../src/history-store.ts')

after(async () => { await fs.rm(root, { recursive: true, force: true }) })

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const request = { mode: 'text', model: 'gpt-image-2', prompt: 'a cat', size: '1:1', quality: 'auto', detail: '', n: 1 }
const channel = { id: 'test', preset: '', name: 'Test', apiUrl: 'https://example.test/v1', apiKey: 'key-a', apiUrlFull: false, models: [] }

test('generationCacheKey covers model, prompt, references and channel but not API keys', () => {
  const key = generationCacheKey(request, channel)
  assert.equal(generationCacheKey({ ...request }, { ...channel, apiKey: 'another-key' }), key)
  assert.notEqual(generationCacheKey({ ...request, prompt: 'a dog' }, channel), key)
  assert.notEqual(generationCacheKey({ ...request, model: 'gpt-image-2.6-sunburst' }, channel), key)
  assert.notEqual(generationCacheKey({ ...request, image: `data:image/png;base64,${PNG}` }, channel), key)
  assert.notEqual(generationCacheKey(request, { ...channel, apiUrl: 'https://other.test/v1' }), key)
})

test('identical requests reuse the saved result without calling upstream', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1
    return Response.json({ data: [{ b64_json: PNG }] })
  })
  const prompts = []
  const runtime = new ImageGenerationRuntime(
    () => ({ channels: [{ ...channel, apiKey: 'key-a' }], defaultChannelId: 'test', cacheEnabled: true }),
    undefined,
    undefined,
    { record: async input => { prompts.push(input) } },
  )
  const first = await runtime.run(request)
  assert.equal(calls, 1)
  assert.equal(first.images[0].cached, undefined)
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0].text, 'a cat')

  const second = await runtime.run(request)
  assert.equal(calls, 1, 'cache hit must not call upstream')
  assert.equal(second.images[0].cached, true)
  assert.equal(second.images[0].cachedFrom, first.images[0].historyId)
  assert.equal(second.images[0].durationMs, 0)
  assert.equal(second.images[0].b64, PNG)
  assert.notEqual(second.images[0].historyId, first.images[0].historyId)
  assert.equal(prompts.length, 2)

  const third = await runtime.run({ ...request, noCache: true })
  assert.equal(calls, 2)
  assert.equal(third.images[0].cached, undefined)

  const fourth = await runtime.run({ ...request, prompt: 'a dog' })
  assert.equal(calls, 3)
  const history = await listHistory()
  assert.equal(history.length, 4)
  assert.equal(history.filter(entry => entry.images.some(image => image.cached === true)).length, 1)
  const cachedEntry = history.find(entry => entry.id === second.images[0].historyId)
  assert.ok(cachedEntry)
  assert.equal(cachedEntry.images[0].cached, true)
  assert.equal(cachedEntry.images[0].cachedFrom, first.images[0].historyId)
  const bytes = await readHistoryImage(path.basename(cachedEntry.images[0].url))
  assert.deepEqual(bytes.data, Buffer.from(PNG, 'base64'))
})

test('cache is disabled when the channel view does not enable it', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1
    return Response.json({ data: [{ b64_json: PNG }] })
  })
  const runtime = new ImageGenerationRuntime(() => ({ channels: [channel], defaultChannelId: 'test' }))
  await runtime.run({ ...request, prompt: 'cache-off' })
  await runtime.run({ ...request, prompt: 'cache-off' })
  assert.equal(calls, 2)
})

test('a failing API key is retried with the next key and its cooldown is remembered', async t => {
  const auths = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const auth = init?.headers?.Authorization ?? init?.headers?.authorization
    auths.push(auth)
    if (auth === 'Bearer bad-1') return Response.json({ message: 'bad key' }, { status: 401 })
    if (auth === 'Bearer bad-2') return Response.json({ message: 'quota' }, { status: 402 })
    return Response.json({ data: [{ b64_json: PNG }] })
  })
  const runtime = new ImageGenerationRuntime(
    () => ({ channels: [{ ...channel, apiKey: 'bad-1,bad-2,good-3' }], defaultChannelId: 'test' }),
    { append: async () => [] },
  )
  const first = await runtime.run({ ...request, prompt: 'multi-key-one' })
  assert.equal(first.images[0].b64, PNG)
  assert.deepEqual(auths, ['Bearer bad-1', 'Bearer bad-2', 'Bearer good-3'])

  const second = await runtime.run({ ...request, prompt: 'multi-key-two' })
  assert.equal(second.images[0].b64, PNG)
  assert.equal(auths.at(-1), 'Bearer good-3', 'cooling keys are moved behind a healthy key')
  assert.equal(auths.length, 4)
})

test('all failing keys produce one aggregated upstream error', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'bad key' }, { status: 401 }))
  const runtime = new ImageGenerationRuntime(
    () => ({ channels: [{ ...channel, apiKey: 'bad-1,bad-2' }], defaultChannelId: 'test' }),
    { append: async () => [] },
  )
  await assert.rejects(runtime.run(request), error => {
    assert.equal(error.code, 'upstream-rejected')
    assert.match(error.message, /已尝试 2 个 API Key/)
    return true
  })
})
