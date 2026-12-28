import assert from 'node:assert/strict'
import test from 'node:test'
import { promptCharLimit } from '../src/model-catalog.ts'
import { routeChannelConnected, routeImageModel, routeModelFits } from '../src/model-router.ts'

const mapping = (alias, id = alias) => ({ alias, id })
const channel = (id, overrides = {}) => ({
  id,
  preset: '',
  name: id,
  apiUrl: 'https://example.test/v1',
  apiUrlFull: false,
  models: [mapping('gpt-image-2')],
  ...overrides,
})
const connected = (id, models, overrides = {}) => channel(id, { apiKey: 'test-key', models: models.map(item => mapping(item)), ...overrides })
const view = (...channels) => ({ channels, defaultChannelId: channels[0]?.id ?? '' })
const request = (overrides = {}) => ({
  mode: 'text',
  model: 'auto',
  prompt: 'a cat',
  size: '1:1',
  quality: 'auto',
  n: 1,
  detail: '',
  ...overrides,
})

test('smart routing prefers the configured default channel', () => {
  const fallback = connected('backup', ['gpt-image-2'])
  const preferred = connected('primary', ['gpt-image-2'])
  const result = routeImageModel(view(preferred, fallback), request())
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.route.channelId, 'primary')
  assert.equal(result.route.model, 'gpt-image-2')
  assert.equal(result.considered, 2)
})

test('smart routing skips channels without usable credentials', () => {
  const noKey = channel('no-key', { models: [mapping('gpt-image-2')] })
  const subscription = channel('sub', { auth: 'subscription', models: [mapping('gpt-image-2')] })
  const ready = connected('ready', ['gpt-image-2'])
  const result = routeImageModel(view(noKey, subscription, ready), request())
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.route.channelId, 'ready')
  assert.equal(result.considered, 1)
})

test('an SD WebUI channel is connected without an API key', () => {
  const sd = channel('local-sd', {
    apiUrl: 'http://127.0.0.1:7860',
    protocol: 'sdwebui',
    models: [mapping('sd-model')],
  })
  assert.equal(routeChannelConnected(sd), true)
  const result = routeImageModel(view(sd), request())
  assert.equal(result.ok, true)
})

test('smart routing honors a requested native quality tier', () => {
  const channelWithBoth = connected('both', ['gpt-image-2', 'gpt-image-2.6-sunburst'])
  const result = routeImageModel(view(channelWithBoth), request({ qualityTier: 'xhigh' }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.route.model, 'gpt-image-2.6-sunburst')
  assert.equal(result.route.upstream, 'gpt-image-2.6-sunburst')
})

test('smart routing honors 8K clarity capability', () => {
  const channelWithBoth = connected('both', ['gpt-image-2', 'nanobanana3'])
  const result = routeImageModel(view(channelWithBoth), request({ quality: '8k' }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.route.model, 'nanobanana3')
})

test('smart routing honors extended aspect ratios', () => {
  const channelWithBoth = connected('both', ['gpt-image-2', 'nanobanana3'])
  const result = routeImageModel(view(channelWithBoth), request({ size: '4:5' }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.route.model, 'nanobanana3')
})

test('smart routing requires an edit-capable model and enough reference slots', () => {
  const both = connected('both', ['gpt-image-2', 'nanobanana3'])
  assert.equal(routeModelFits(both, 'gpt-image-2', request({ mode: 'edit', image: 'data:image/png;base64,AA' })), true)
  const eleven = Array.from({ length: 10 }, () => 'data:image/png;base64,AA')
  const result = routeImageModel(view(both), request({
    mode: 'edit',
    image: 'data:image/png;base64,AA',
    images: eleven,
  }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.route.model, 'nanobanana3', 'gpt-image-2 accepts only 10 references while nanobanana3 accepts 14')
})

test('smart routing only sends masks to native images/edits channels', () => {
  const jsonEdit = connected('json-edit', ['gpt-image-2'], { editViaGenerations: true })
  const native = connected('native', ['gpt-image-2'])
  const result = routeImageModel(view(jsonEdit, native), request({
    mode: 'edit',
    image: 'data:image/png;base64,AA',
    mask: 'data:image/png;base64,AA',
  }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.route.channelId, 'native')
})

test('smart routing rejects prompts at or over a candidate prompt limit', () => {
  const limit = promptCharLimit('image-01')
  assert.notEqual(limit, null)
  if (limit === null) return
  const only = connected('only', ['image-01'])
  const result = routeImageModel(view(only), request({ prompt: 'x'.repeat(limit) }))
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.code, 'no-compatible-model')
})

test('smart routing reports no channels and no compatible model separately', () => {
  const empty = routeImageModel(view(), request())
  assert.equal(empty.ok, false)
  if (!empty.ok) assert.equal(empty.code, 'no-channels')
  const noMatch = routeImageModel(view(connected('only', ['gpt-image-2'])), request({ quality: '8k' }))
  assert.equal(noMatch.ok, false)
  if (!noMatch.ok) assert.equal(noMatch.code, 'no-compatible-model')
})

test('an explicit channelId restricts candidates to that channel', () => {
  const first = connected('first', ['gpt-image-2'])
  const second = connected('second', ['nanobanana3'])
  const result = routeImageModel(view(first, second), request({ channelId: 'second', size: '21:9' }))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.route.channelId, 'second')
  assert.equal(result.route.model, 'nanobanana3')
})
