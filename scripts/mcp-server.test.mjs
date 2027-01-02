import assert from 'node:assert/strict'
import test from 'node:test'
import { handleMcpRequest, selectMcpEntries } from '../src/mcp-server.ts'

function context(overrides = {}) {
  return {
    version: '1.66.0',
    modelIds: () => ['model-a', 'model-b'],
    generate: async request => ({
      model: request.model || 'model-a',
      images: [{ b64: 'AAAA', mime: 'image/png', revisedPrompt: 'brief' }],
    }),
    ...overrides,
  }
}

test('MCP initialize, ping, and tool listing use JSON-RPC 2.0', async () => {
  const initialized = await handleMcpRequest(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    context(),
  )
  assert.equal(initialized.status, 200)
  assert.equal(initialized.body.jsonrpc, '2.0')
  assert.equal(initialized.body.id, 1)
  assert.equal(initialized.body.result.protocolVersion, '2024-11-05')
  assert.equal(initialized.body.result.serverInfo.name, 'dsh-imagegen')
  assert.equal(initialized.body.result.serverInfo.version, '1.66.0')
  assert.equal(initialized.body.result.capabilities.tools.listChanged, false)

  const notification = await handleMcpRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }, context())
  assert.equal(notification.status, 202)
  assert.equal(notification.body, undefined)

  const ping = await handleMcpRequest({ jsonrpc: '2.0', id: 'p', method: 'ping' }, context())
  assert.deepEqual(ping.body.result, {})

  const listed = await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, context())
  assert.deepEqual(listed.body.result.tools.map(tool => tool.name), ['generate_image', 'list_models', 'list_history', 'search_gallery'])
  assert.deepEqual(listed.body.result.tools[0].inputSchema.required, ['prompt'])
})

test('MCP tools/call generates an image and returns image content', async () => {
  let captured
  const reply = await handleMcpRequest(
    {
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'generate_image', arguments: { prompt: 'a cat', size: '1536x1024', quality: 'high', n: 2 } },
    },
    context({ generate: async request => { captured = request; return { model: 'model-b', images: [{ b64: 'BBBB', mime: 'image/jpeg' }] } } }),
  )
  assert.equal(reply.status, 200)
  assert.equal(captured.prompt, 'a cat')
  assert.equal(captured.size, '3:2')
  assert.equal(captured.quality, '4k')
  assert.equal(captured.qualityTier, 'high')
  assert.equal(reply.body.result.content[0].type, 'text')
  assert.match(reply.body.result.content[0].text, /model-b/)
  assert.deepEqual(reply.body.result.content[1], { type: 'image', data: 'BBBB', mimeType: 'image/jpeg' })
})

test('MCP list_models and tool error paths are explicit', async () => {
  const models = await handleMcpRequest(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_models', arguments: {} } },
    context(),
  )
  assert.equal(models.body.result.content[0].text, 'model-a\nmodel-b')
  assert.deepEqual(models.body.result.structuredContent.models, ['model-a', 'model-b'])

  const invalidPrompt = await handleMcpRequest(
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'generate_image', arguments: {} } },
    context(),
  )
  assert.equal(invalidPrompt.body.result.isError, true)
  assert.match(invalidPrompt.body.result.content[0].text, /prompt/)

  const failed = await handleMcpRequest(
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'generate_image', arguments: { prompt: 'x' } } },
    context({ generate: async () => { throw new Error('upstream down') } }),
  )
  assert.equal(failed.body.result.isError, true)
  assert.match(failed.body.result.content[0].text, /upstream down/)

  const unknown = await handleMcpRequest(
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'nope' } },
    context(),
  )
  assert.equal(unknown.body.error.code, -32602)
})

test('MCP rejects invalid JSON-RPC envelopes and unknown methods', async () => {
  assert.equal((await handleMcpRequest({ jsonrpc: '1.0', id: 1, method: 'ping' }, context())).body.error.code, -32600)
  assert.equal((await handleMcpRequest({ jsonrpc: '2.0', id: {}, method: 'ping' }, context())).body.error.code, -32600)
  const unknown = await handleMcpRequest({ jsonrpc: '2.0', id: 8, method: 'resources/list' }, context())
  assert.equal(unknown.body.error.code, -32601)
})

const storedEntries = [
  {
    id: 'g1', createdAt: 100, mode: 'text', model: 'model-a',
    prompt: 'a red fox in snow', images: [{}, {}], tags: ['fox', 'snow'], folderId: 'folder-1',
    ocrText: 'WINTER SALE',
  },
  {
    id: 'g2', createdAt: 300, mode: 'edit', model: 'model-b',
    prompt: 'city at night', title: 'Neon City', images: [{}], tags: ['city'],
  },
  {
    id: 'g3', createdAt: 200, mode: 'text', model: 'model-a',
    prompt: 'quiet forest', images: [{}], tags: ['forest'],
    ocrText: 'x'.repeat(300),
  },
]

test('MCP list_history returns compact newest-first metadata', async () => {
  const reply = await handleMcpRequest(
    { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'list_history', arguments: {} } },
    context({ listHistory: async () => storedEntries }),
  )
  const entries = reply.body.result.structuredContent.entries
  assert.deepEqual(entries.map(entry => entry.id), ['g2', 'g3', 'g1'])
  assert.equal(entries[0].images, 1)
  assert.equal(entries[0].title, 'Neon City')
  assert.equal(entries[1].model, 'model-a')
  assert.equal(entries[1].ocrText.length, 241)
  assert.ok(entries[1].ocrText.endsWith('…'))
  assert.equal(entries[2].prompt, 'a red fox in snow')
  assert.ok(reply.body.result.content[0].text.includes('"id": "g2"'))
})

test('MCP search_gallery filters by text, OCR, tag and limit', async () => {
  const galleryContext = context({ listGallery: async () => storedEntries })
  const call = async args => (await handleMcpRequest(
    { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'search_gallery', arguments: args } },
    galleryContext,
  )).body.result

  const byText = await call({ query: 'winter' })
  assert.deepEqual(byText.structuredContent.entries.map(entry => entry.id), ['g1'])

  const byOcr = await call({ query: 'forest' })
  assert.deepEqual(byOcr.structuredContent.entries.map(entry => entry.id), ['g3'])

  const byTag = await call({ tag: 'CITY' })
  assert.deepEqual(byTag.structuredContent.entries.map(entry => entry.id), ['g2'])

  const limited = await call({ limit: 1 })
  assert.equal(limited.structuredContent.entries.length, 1)
  assert.equal(limited.structuredContent.entries[0].id, 'g2')

  const none = await call({ query: 'not-present' })
  assert.equal(none.structuredContent.entries.length, 0)
  assert.equal(none.content[0].text, 'No matching entries.')
})

test('MCP read tools report unavailable stores and selection clamps limits', async () => {
  const unavailable = await handleMcpRequest(
    { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'list_history', arguments: {} } },
    context(),
  )
  assert.equal(unavailable.body.result.isError, true)
  assert.match(unavailable.body.result.content[0].text, /not available/)

  const failed = await handleMcpRequest(
    { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'list_history', arguments: {} } },
    context({ listHistory: async () => { throw new Error('disk broken') } }),
  )
  assert.equal(failed.body.result.isError, true)
  assert.match(failed.body.result.content[0].text, /disk broken/)

  assert.equal(selectMcpEntries(storedEntries, { limit: 0 }, 10).length, 1)
  assert.equal(selectMcpEntries(storedEntries, { limit: 999 }, 10).length, 3)
  assert.equal(selectMcpEntries(storedEntries, {}, 2).length, 2)
  assert.equal(selectMcpEntries(storedEntries, { query: 'COMBO' }).length, 0)
  assert.equal(selectMcpEntries([{ id: 'x', createdAt: 1, mode: 'text', model: 'm', prompt: 'p', images: [] }], {}).length, 1)
})
