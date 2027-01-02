import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'imagegen-gateway-routes-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')
const { API_GATEWAY_API } = await import('../src/protocol.ts')

function fixture({ mode = 'trusted-host', runtime } = {}) {
  return makeRoutes({
    resolve: () => ({ apiUrl: '', apiKey: '' }),
    resolveChannels: () => ({
      channels: [{
        id: 'ch', name: 'Ch', preset: '', apiUrl: 'https://up.example/v1', apiKey: 'k', apiUrlFull: false,
        models: [{ alias: 'test-model', id: 'test-model' }],
      }],
      defaultChannelId: 'ch',
    }),
    resolveRemoteAccess: () => mode,
    resolveConnection: () => ({ browserPeer: { id: 'owner' }, admit: () => ({ peer: { id: 'owner' } }) }),
    settings: { writable: true, describe: () => [], mutate: async () => {} },
    history: { list: async () => [], append: async () => [], remove: async () => [], removeMany: async () => [], clear: async () => [], readImage: async () => undefined },
    gallery: {
      list: async () => [],
      listContents: async () => ({ entries: [], folders: [] }),
      append: async () => ({ entries: [], added: false }),
      remove: async () => [],
      clear: async () => [],
      readImage: async () => undefined,
    },
    runtime: runtime ?? { run: async () => ({ images: [] }), queue: { setConcurrency() {} } },
  })
}

function invoke(route, { method = 'POST', body, headers = {}, remoteAddress = '127.0.0.1', host = 'localhost' } = {}) {
  return (async () => {
    const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const req = Readable.from(chunks)
    const origin = headers.origin ?? (host === 'localhost' ? 'http://localhost' : `https://${host}`)
    Object.assign(req, {
      headers: { host, origin, 'content-type': 'application/json', ...headers },
      socket: { remoteAddress },
      method,
      url: route.path,
    })
    let status = 0
    let content = Buffer.alloc(0)
    const res = {
      setHeader() {},
      writeHead(code) { status = code },
      end(value) { if (value !== undefined) content = Buffer.isBuffer(value) ? value : Buffer.from(String(value)) },
    }
    await route.handler(req, res)
    let parsed
    try { parsed = JSON.parse(content.toString('utf8')) } catch { /* non-JSON */ }
    return { status, body: parsed, text: content.toString('utf8') }
  })()
}

const routeOf = (routes, pathName) => routes.find(route => route.path === pathName)
const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }

test('API gateway authenticates keys and translates OpenAI image requests', async () => {
  let captured
  const runtime = {
    run: async request => {
      captured = request
      return { images: [{ b64: 'AAAA', mime: 'image/png', revisedPrompt: 'better' }] }
    },
    queue: { setConcurrency() {} },
  }
  const routes = fixture({ runtime })

  const created = await invoke(routeOf(routes, API_GATEWAY_API.keyCreate), { body: { name: '自动化' }, ...owner })
  assert.equal(created.status, 200)
  assert.equal(created.body.ok, true)
  assert.match(created.body.key, /^dshimg_/)
  assert.equal(created.body.overview.keys.length, 1)
  assert.equal(created.body.record.name, '自动化')

  const auth = { authorization: `Bearer ${created.body.key}` }
  const models = await invoke(routeOf(routes, API_GATEWAY_API.models), { method: 'GET', headers: auth, ...owner })
  assert.equal(models.status, 200)
  assert.deepEqual(models.body.data.map(model => model.id), ['test-model'])

  const images = await invoke(routeOf(routes, API_GATEWAY_API.images), {
    body: { model: 'test-model', prompt: 'a cat', size: '1536x1024', quality: 'high', n: 2 },
    headers: auth,
    ...owner,
  })
  assert.equal(images.status, 200)
  assert.equal(images.body.data[0].b64_json, 'AAAA')
  assert.equal(images.body.data[0].revised_prompt, 'better')
  assert.equal(captured.model, 'test-model')
  assert.equal(captured.size, '3:2')
  assert.equal(captured.quality, '4k')
  assert.equal(captured.qualityTier, 'high')
  assert.equal(captured.n, 2)

  const noAuth = await invoke(routeOf(routes, API_GATEWAY_API.images), { body: { prompt: 'x' }, ...owner })
  assert.equal(noAuth.status, 401)
  const badBody = await invoke(routeOf(routes, API_GATEWAY_API.images), { body: { prompt: '' }, headers: auth, ...owner })
  assert.equal(badBody.status, 400)
  const crossSite = await invoke(routeOf(routes, API_GATEWAY_API.models), {
    method: 'GET', headers: { ...auth, 'sec-fetch-site': 'cross-site' }, ...owner,
  })
  assert.equal(crossSite.status, 403)
})

test('API gateway allows trusted-host clients but never key-less access', async () => {
  const routes = fixture({
    runtime: { run: async () => ({ images: [{ b64: 'AAAA', mime: 'image/png' }] }), queue: { setConcurrency() {} } },
  })
  const created = await invoke(routeOf(routes, API_GATEWAY_API.keyCreate), { body: {}, ...owner })
  const auth = { authorization: `Bearer ${created.body.key}` }
  const remote = { host: 'api.example.test', origin: 'https://api.example.test', remoteAddress: '203.0.113.5' }
  const allowed = await invoke(routeOf(routes, API_GATEWAY_API.images), { body: { prompt: 'x' }, headers: auth, ...remote })
  assert.equal(allowed.status, 200)
  const denied = await invoke(routeOf(routes, API_GATEWAY_API.images), { body: { prompt: 'x' }, ...remote })
  assert.equal(denied.status, 401)

  const revoked = await invoke(routeOf(routes, API_GATEWAY_API.keyRevoke), { body: { id: created.body.record.id }, ...owner })
  assert.equal(revoked.status, 200)
  assert.equal(revoked.body.keys[0].revokedAt > 0, true)
  const after = await invoke(routeOf(routes, API_GATEWAY_API.models), { method: 'GET', headers: auth, ...owner })
  assert.equal(after.status, 401)

  const readOnly = fixture({ mode: 'read-only' })
  const key = await invoke(routeOf(readOnly, API_GATEWAY_API.keyCreate), { body: {}, ...owner })
  const external = await invoke(routeOf(readOnly, API_GATEWAY_API.models), {
    method: 'GET', headers: { authorization: `Bearer ${key.body.key}` }, ...remote,
  })
  assert.equal(external.status, 403)
})

test('MCP endpoint supports initialize, tools/list, and tools/call with the same key', async () => {
  let captured
  const runtime = {
    run: async request => {
      captured = request
      return { model: 'test-model', images: [{ b64: 'BBBB', mime: 'image/png' }] }
    },
    queue: { setConcurrency() {} },
  }
  const routes = fixture({ runtime })
  const created = await invoke(routeOf(routes, API_GATEWAY_API.keyCreate), { body: {}, ...owner })
  const auth = { authorization: `Bearer ${created.body.key}`, accept: 'application/json, text/event-stream' }
  const mcp = routeOf(routes, API_GATEWAY_API.mcp)

  const init = await invoke(mcp, {
    body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    headers: auth, ...owner,
  })
  assert.equal(init.status, 200)
  assert.equal(init.body.result.protocolVersion, '2025-03-26')
  assert.equal(init.body.result.capabilities.tools.listChanged, false)

  const tools = await invoke(mcp, { body: { jsonrpc: '2.0', id: 2, method: 'tools/list' }, headers: auth, ...owner })
  assert.deepEqual(tools.body.result.tools.map(tool => tool.name), ['generate_image', 'list_models', 'list_history', 'search_gallery'])

  const call = await invoke(mcp, {
    body: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'generate_image', arguments: { prompt: 'a cat', model: 'test-model', size: '1024x1024' } } },
    headers: auth, ...owner,
  })
  assert.equal(call.status, 200)
  assert.equal(captured.model, 'test-model')
  assert.equal(captured.size, '1:1')
  assert.equal(call.body.result.content[0].type, 'text')
  assert.deepEqual(call.body.result.content[1], { type: 'image', data: 'BBBB', mimeType: 'image/png' })

  const history = await invoke(mcp, {
    body: { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'list_history', arguments: { limit: 5 } } },
    headers: auth, ...owner,
  })
  assert.equal(history.status, 200)
  assert.ok(Array.isArray(history.body.result.structuredContent.entries))

  const notification = await invoke(mcp, {
    body: { jsonrpc: '2.0', method: 'notifications/initialized' }, headers: auth, ...owner,
  })
  assert.equal(notification.status, 202)

  const noAuth = await invoke(mcp, { body: { jsonrpc: '2.0', id: 4, method: 'ping' }, ...owner })
  assert.equal(noAuth.status, 401)
  const wrongMethod = await invoke(mcp, { method: 'GET', headers: auth, ...owner })
  assert.equal(wrongMethod.status, 405)
})
