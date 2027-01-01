/**
 * HTTP contract for the self-hosted image bed against the built bundle:
 * publish, list, anonymous image serving, revocation and base URL fallback.
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-bed-routes-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')

after(async () => { await fs.rm(root, { recursive: true, force: true }) })

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG = Buffer.from(PNG_BASE64, 'base64')

let publicBaseUrl = 'https://cdn.example.com/vault/'
const routes = makeRoutes({
  settings: {
    describe: () => [{ ns: 'dsh-imagegen', value: { publicBaseUrl } }],
    mutate: async () => {},
  },
  resolve: () => ({ apiUrl: '', apiKey: '' }),
})

function route(path) {
  return routes.find(candidate => candidate.path === path)
}

async function invoke(target, body, options = {}) {
  const method = options.method ?? 'POST'
  const headers = { host: 'localhost:3000', ...options.headers }
  let payload = options.raw
  if (method === 'POST' && payload === undefined) {
    headers['content-type'] = 'application/json'
    payload = JSON.stringify(body ?? {})
  }
  const request = Object.assign(Readable.from(payload === undefined ? [] : [Buffer.from(payload)]), {
    headers,
    socket: { remoteAddress: options.remoteAddress ?? '127.0.0.1', encrypted: options.encrypted === true },
    method,
    url: options.url ?? target.path,
  })
  const state = { status: 0, headers: {}, body: undefined }
  const response = {
    writeHead(status, responseHeaders) {
      state.status = status
      for (const [name, value] of Object.entries(responseHeaders ?? {})) state.headers[name.toLowerCase()] = value
    },
    setHeader(name, value) { state.headers[name.toLowerCase()] = value },
    end(value) { state.body = value },
  }
  await target.handler(request, response)
  return { status: state.status, headers: state.headers, body: state.body, json: () => JSON.parse(state.body) }
}

const publishRoute = () => route('/api/dsh-imagegen/image-bed/publish')
const listRoute = () => route('/api/dsh-imagegen/image-bed/list')
const revokeRoute = () => route('/api/dsh-imagegen/image-bed/revoke')
const imageRoute = () => route('/api/dsh-imagegen/image-bed/image')
const imagePath = token => `/api/dsh-imagegen/image-bed/image/${token}`

test('publish, list, serve anonymously, then revoke', async () => {
  const publish = await invoke(publishRoute(), { dataUrl: `data:image/png;base64,${PNG_BASE64}`, title: 'Cat' })
  assert.equal(publish.status, 200)
  const published = publish.json()
  assert.equal(published.ok, true)
  assert.match(published.record.token, /^[A-Za-z0-9_-]{16,64}$/)
  assert.equal(published.record.title, 'Cat')
  assert.equal(published.url, `https://cdn.example.com/vault/api/dsh-imagegen/image-bed/image/${published.record.token}`)

  const listed = (await invoke(listRoute(), {})).json()
  assert.equal(listed.ok, true)
  const entry = listed.images.find(item => item.record.token === published.record.token)
  assert.equal(entry.url, published.url)
  assert.equal(entry.record.views, 0)

  const served = await invoke(imageRoute(), undefined, { method: 'GET', url: imagePath(published.record.token) })
  assert.equal(served.status, 200)
  assert.equal(served.headers['content-type'], 'image/png')
  assert.equal(served.headers['access-control-allow-origin'], '*')
  assert.equal(served.headers['x-content-type-options'], 'nosniff')
  assert.deepEqual(served.body, PNG)

  const head = await invoke(imageRoute(), undefined, { method: 'HEAD', url: imagePath(published.record.token) })
  assert.equal(head.status, 200)
  assert.equal(head.body, undefined)

  const wrongMethod = await invoke(imageRoute(), undefined, { method: 'POST', url: imagePath(published.record.token) })
  assert.equal(wrongMethod.status, 405)

  const afterView = (await invoke(listRoute(), {})).json()
  assert.equal(afterView.images.find(item => item.record.token === published.record.token).record.views, 2)

  const missing = await invoke(imageRoute(), undefined, { method: 'GET', url: imagePath('unknown-token-123456') })
  assert.equal(missing.status, 404)
  assert.equal(missing.json().code, 'image-bed-not-found')

  const revoked = await invoke(revokeRoute(), { token: published.record.token })
  assert.equal(revoked.status, 200)
  assert.equal(revoked.json().ok, true)
  const gone = await invoke(imageRoute(), undefined, { method: 'GET', url: imagePath(published.record.token) })
  assert.equal(gone.status, 404)
  const revokedAgain = await invoke(revokeRoute(), { token: published.record.token })
  assert.equal(revokedAgain.status, 404)
  assert.equal(revokedAgain.json().code, 'image-bed-not-found')
})

test('publish validates input', async () => {
  const invalid = await invoke(publishRoute(), { dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' })
  assert.equal(invalid.status, 415)
  assert.equal(invalid.json().code, 'image-bed-invalid-image')
  const unknown = await invoke(publishRoute(), { ok: true }, { method: 'POST', raw: '{bad json' })
  assert.equal(unknown.status, 400)
})

test('image bed routes require authorization for non-loopback requests', async () => {
  const denied = await invoke(publishRoute(), { dataUrl: `data:image/png;base64,${PNG_BASE64}` }, { remoteAddress: '10.0.0.8' })
  assert.notEqual(denied.status, 200)
  assert.equal(denied.json().ok, false)
})

test('public URL falls back to the request origin when no base is configured', async () => {
  publicBaseUrl = ''
  try {
    const viaHost = await invoke(publishRoute(), { dataUrl: `data:image/png;base64,${PNG_BASE64}` })
    assert.equal(viaHost.json().url, `http://localhost:3000/api/dsh-imagegen/image-bed/image/${viaHost.json().record.token}`)
    const viaForwarded = await invoke(publishRoute(), { dataUrl: `data:image/png;base64,${PNG_BASE64}` }, {
      headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'images.example.org' },
    })
    assert.match(viaForwarded.json().url, /^https:\/\/images\.example\.org\/api\/dsh-imagegen\/image-bed\/image\//)
  } finally {
    publicBaseUrl = 'https://cdn.example.com/vault/'
  }
})
