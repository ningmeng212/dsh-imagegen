/**
 * HTTP contract for the audit log against the built bundle: mutating routes
 * append entries, owners can list/filter/clear, and non-loopback callers are
 * rejected.
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-audit-routes-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')

after(async () => { await fs.rm(root, { recursive: true, force: true }) })

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const routes = makeRoutes({
  settings: {
    describe: () => [{ ns: 'dsh-imagegen', value: { publicBaseUrl: '' } }],
    mutate: async () => {},
  },
  resolve: () => ({ apiUrl: '', apiKey: '' }),
})

const route = pathname => routes.find(candidate => candidate.path === pathname)

async function invoke(target, body, options = {}) {
  const method = options.method ?? 'POST'
  const headers = { host: 'localhost:3000' }
  let payload
  if (method === 'POST') {
    headers['content-type'] = 'application/json'
    payload = JSON.stringify(body ?? {})
  }
  const request = Object.assign(Readable.from(payload === undefined ? [] : [Buffer.from(payload)]), {
    headers,
    socket: { remoteAddress: options.remoteAddress ?? '127.0.0.1' },
    method,
    url: target.path,
  })
  const state = { status: 0, body: undefined }
  const response = {
    writeHead(status) { state.status = status },
    setHeader() {},
    end(value) { state.body = value },
  }
  await target.handler(request, response)
  return { status: state.status, json: () => JSON.parse(state.body) }
}

test('mutating routes append audit entries and list returns them newest first', async () => {
  const published = await invoke(route('/api/dsh-imagegen/image-bed/publish'), {
    dataUrl: `data:image/png;base64,${PNG_BASE64}`,
    title: 'private title should not be logged',
  })
  assert.equal(published.json().ok, true)
  const token = published.json().record.token
  await invoke(route('/api/dsh-imagegen/image-bed/revoke'), { token })
  await invoke(route('/api/dsh-imagegen/history/clear'), {})
  await invoke(route('/api/dsh-imagegen/gallery/clear'), {})

  const listed = (await invoke(route('/api/dsh-imagegen/audit/list'), {})).json()
  assert.equal(listed.ok, true)
  const actions = listed.events.map(event => event.action)
  assert.deepEqual(actions.slice(0, 4), ['gallery.clear', 'history.clear', 'image-bed.revoke', 'image-bed.publish'])
  const publishEvent = listed.events.find(event => event.action === 'image-bed.publish')
  assert.equal(publishEvent.actor, 'local')
  assert.match(publishEvent.detail, /^token=[A-Za-z0-9_-]+ bytes=\d+$/)
  const revokeEvent = listed.events.find(event => event.action === 'image-bed.revoke')
  assert.equal(revokeEvent.detail, `token=${token}`)

  const raw = await fs.readFile(path.join(root, 'dsh-imagegen', 'audit.json'), 'utf8')
  assert.ok(!raw.includes('private title should not be logged'))

  const limited = (await invoke(route('/api/dsh-imagegen/audit/list'), { limit: 2 })).json()
  assert.equal(limited.events.length, 2)
  assert.deepEqual(limited.events.map(event => event.action), ['gallery.clear', 'history.clear'])
})

test('clear empties the log and records the clear itself', async () => {
  const cleared = (await invoke(route('/api/dsh-imagegen/audit/clear'), {})).json()
  assert.equal(cleared.ok, true)
  assert.ok(cleared.cleared >= 4)
  const listed = (await invoke(route('/api/dsh-imagegen/audit/list'), {})).json()
  assert.deepEqual(listed.events.map(event => event.action), ['audit.clear'])
  assert.equal(listed.events[0].detail, `removed=${cleared.cleared}`)
})

test('audit routes reject non-loopback callers', async () => {
  const denied = await invoke(route('/api/dsh-imagegen/audit/list'), {}, { remoteAddress: '10.0.0.9' })
  assert.notEqual(denied.status, 200)
  assert.equal(denied.json().ok, false)
})
