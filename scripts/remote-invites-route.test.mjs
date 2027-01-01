import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'imagegen-invite-routes-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')
const { AUDIT_API, GALLERY_API, REMOTE_INVITE_API } = await import('../src/protocol.ts')

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const galleryEntry = {
  id: 'gallery-1', createdAt: 1700000000000, mode: 'text', model: 'test-model', prompt: 'private prompt',
  title: '公开标题', size: '1:1', quality: 'auto', detail: '', n: 1,
  images: [{ url: '/api/dsh-imagegen/gallery/image/a.png', mime: 'image/png', width: 1, height: 1 }],
}

function fixture({ mode = 'trusted-host', runtime, galleryList = [galleryEntry], galleryUpdateVisibility, channels } = {}) {
  const resolvedChannels = channels ?? [{ id: 'ch', name: 'Ch', preset: '', apiUrl: 'https://up.example/v1', apiKey: 'k', apiUrlFull: false, models: [{ alias: 'test-model', id: 'test-model' }] }]
  return makeRoutes({
    resolve: () => ({ apiUrl: '', apiKey: '' }),
    resolveChannels: () => ({ channels: resolvedChannels, defaultChannelId: resolvedChannels[0]?.id ?? 'ch' }),
    resolveRemoteAccess: () => mode,
    resolveConnection: () => ({ browserPeer: { id: 'owner' }, admit: () => ({ peer: { id: 'owner' } }) }),
    settings: { writable: true, describe: () => [], mutate: async () => {} },
    history: { list: async () => [], append: async () => [], remove: async () => [], removeMany: async () => [], clear: async () => [], readImage: async () => undefined },
    gallery: {
      list: async () => galleryList,
      listContents: async () => ({ entries: galleryList, folders: [] }),
      append: async () => ({ entries: [], added: false }),
      remove: async () => [],
      clear: async () => [],
      readImage: async file => file === 'a.png' || file === 'b.png' ? { data: Buffer.from(png, 'base64'), mime: 'image/png' } : undefined,
      ...galleryUpdateVisibility === undefined ? {} : { updateVisibility: galleryUpdateVisibility },
    },
    runtime: runtime ?? { run: async () => ({ images: [] }), queue: { setConcurrency() {} } },
  })
}

async function invoke(route, { method = 'POST', body, headers = {}, remoteAddress = '127.0.0.1', host = 'localhost', url = route.path } = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  const req = Readable.from(chunks)
  const origin = headers.origin ?? (host === 'localhost' ? 'http://localhost' : `https://${host}`)
  Object.assign(req, {
    headers: { host, origin, 'content-type': 'application/json', ...headers },
    socket: { remoteAddress },
    method,
    url,
  })
  let status = 0
  let responseHeaders = {}
  let content = Buffer.alloc(0)
  const res = {
    setHeader(name, value) { responseHeaders[String(name).toLowerCase()] = value },
    writeHead(code, values) { status = code; for (const [key, value] of Object.entries(values ?? {})) responseHeaders[key.toLowerCase()] = value },
    end(value) { if (value !== undefined) content = Buffer.isBuffer(value) ? value : Buffer.from(String(value)) },
  }
  await route.handler(req, res)
  const text = content.toString('utf8')
  let parsed
  try { parsed = JSON.parse(text) } catch { /* non-JSON (portal HTML) */ }
  return { status, headers: responseHeaders, text, raw: content, body: parsed }
}

const routeOf = (routes, pathName) => routes.find(route => route.path === pathName)

test('owner creates invite; remote guest redeems it, sees gallery, and cannot read metadata secrets', async () => {
  const routes = fixture()
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const overview = routeOf(routes, REMOTE_INVITE_API.overview)
  const before = await invoke(overview, { method: 'GET', ...owner })
  assert.equal(before.status, 200)
  assert.equal(before.body.trustedHost, true)
  assert.equal(before.body.invites.length, 0)

  const create = routeOf(routes, REMOTE_INVITE_API.create)
  const created = await invoke(create, { body: { name: '手机', scope: 'generate', ttlHours: 1, maxUses: 2 }, ...owner })
  assert.equal(created.status, 200)
  assert.equal(created.body.ok, true)
  assert.match(created.body.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
  assert.equal(JSON.stringify(created.body).includes('codeHash'), false)

  const portal = await invoke(routeOf(routes, REMOTE_INVITE_API.portal), { method: 'GET', host: 'images.example', remoteAddress: '203.0.113.9' })
  assert.equal(portal.status, 200)
  assert.match(portal.headers['content-type'], /text\/html/)
  assert.ok(portal.text.includes('DSH 生图'))
  assert.ok(portal.text.includes('下载全部（ZIP）'))
  assert.ok(portal.text.includes('邀请管理'))
  assert.ok(portal.text.includes('每日生成上限'))
  assert.ok(portal.text.includes('允许的模型'))
  assert.ok(portal.text.includes('限额'))
  assert.ok(portal.text.includes('暂停'))
  assert.ok(portal.headers['content-security-policy'].includes("default-src 'none'"))

  const redeem = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: '客厅平板' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(redeem.status, 200)
  assert.equal(redeem.body.ok, true)
  const cookie = String(redeem.headers['set-cookie'] ?? '')
  assert.match(cookie, /dsh_imagegen_invite=/)
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Strict/)
  const cookieHeader = cookie.split(';')[0]

  const session = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9' })
  assert.equal(session.status, 200)
  assert.deepEqual(session.body.device, { name: '客厅平板', scope: 'generate', expiresAt: session.body.device.expiresAt })
  assert.deepEqual(session.body.models, ['test-model'])
  assert.deepEqual(session.body.gallery, [{
    id: 'gallery-1', createdAt: 1700000000000, title: '公开标题', model: 'test-model', size: '1:1',
    images: [{ index: 0, url: '/api/dsh-imagegen/invite/image/a.png', mime: 'image/png', width: 1, height: 1 }],
  }])
  assert.equal(JSON.stringify(session.body).includes('private prompt'), false)

  const image = await invoke(routeOf(routes, REMOTE_INVITE_API.image), {
    method: 'GET', headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  // Prefix route URL is resolved by image path on the request, not route.path.
  assert.equal(image.status, 404) // without the file suffix; fetch the real path below
  const imageReq = routeOf(routes, REMOTE_INVITE_API.image)
  const req = Readable.from([])
  Object.assign(req, {
    headers: { host: 'images.example', origin: 'https://images.example', cookie: cookieHeader },
    socket: { remoteAddress: '203.0.113.9' }, method: 'GET', url: '/api/dsh-imagegen/invite/image/a.png',
  })
  let imageStatus = 0
  let imageBody = Buffer.alloc(0)
  const res = { setHeader() {}, writeHead(code) { imageStatus = code }, end(value) { if (value) imageBody = Buffer.isBuffer(value) ? value : Buffer.from(String(value)) } }
  await imageReq.handler(req, res)
  assert.equal(imageStatus, 200)
  assert.equal(imageBody.length, Buffer.from(png, 'base64').length)

  const other = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: 'B' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(other.status, 200)
  const third = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: 'C' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(third.status, 400)
  assert.equal(third.body.code, 'invite-exhausted')
})

test('read-only invite can view but cannot generate; revocation blocks the device cookie', async () => {
  let captured
  const runtime = { run: async request => { captured = request; return { images: [{ b64: png, mime: 'image/png', width: 1, height: 1 }] } }, queue: { setConcurrency() {} } }
  const routes = fixture({ runtime })
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const created = await invoke(routeOf(routes, REMOTE_INVITE_API.create), { body: { name: '只读', scope: 'read-only', ttlHours: 1, maxUses: 1 }, ...owner })
  const redeemed = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: '只读设备' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const cookieHeader = String(redeemed.headers['set-cookie']).split(';')[0]
  const denied = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { model: 'test-model', prompt: 'test', size: '1:1', quality: 'auto', n: 1 }, headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'invite-read-only')
  assert.equal(captured, undefined)

  const overview = await invoke(routeOf(routes, REMOTE_INVITE_API.overview), { method: 'GET', ...owner })
  const device = overview.body.devices.find(item => item.name === '只读设备')
  assert.ok(device)
  const revoked = await invoke(routeOf(routes, REMOTE_INVITE_API.revoke), { body: { deviceId: device.id }, ...owner })
  assert.equal(revoked.status, 200)
  const session = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9' })
  assert.equal(session.status, 401)
})

test('generate-scope guest gets a restricted text-only runtime request and no-cache', async () => {
  let captured
  const runtime = { run: async request => { captured = request; return { images: [{ b64: png, mime: 'image/png', width: 1, height: 1 }] } }, queue: { setConcurrency() {} } }
  const routes = fixture({ runtime })
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const created = await invoke(routeOf(routes, REMOTE_INVITE_API.create), { body: { name: '生成', scope: 'generate', ttlHours: 1, maxUses: 1 }, ...owner })
  const redeemed = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: '创作设备' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const cookieHeader = String(redeemed.headers['set-cookie']).split(';')[0]
  const generated = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { model: 'test-model', prompt: '  sunset over mountains  ', size: '16:9', quality: '2k', n: 2, channelId: 'evil', image: 'data:image/png;base64,AAAA' },
    headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(generated.status, 200)
  assert.equal(generated.body.ok, true)
  assert.equal(generated.body.images.length, 1)
  assert.equal(captured.mode, 'text')
  assert.equal(captured.model, 'test-model')
  assert.equal(captured.prompt, 'sunset over mountains')
  assert.equal(captured.size, '16:9')
  assert.equal(captured.quality, '2k')
  assert.equal(captured.n, 2)
  assert.equal(captured.noCache, true)
  // Guests cannot choose a channel; the host resolves the default one.
  assert.equal(captured.channelId, 'ch')
  assert.equal(captured.image, undefined)
})

test('guest session lists edit-capable models and generate accepts reference-image edits', async () => {
  let captured
  const runtime = { run: async request => { captured = request; return { images: [{ b64: png, mime: 'image/png', width: 1, height: 1 }] } }, queue: { setConcurrency() {} } }
  const channels = [{
    id: 'ch', name: 'Ch', preset: '', apiUrl: 'https://up.example/v1', apiKey: 'k', apiUrlFull: false,
    models: [
      { alias: 'test-model', id: 'test-model' },
      { alias: 'glm-image', id: 'glm-image' },
    ],
  }]
  const routes = fixture({ runtime, channels })
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const created = await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
    body: { name: '图生图', scope: 'generate', ttlHours: 1, maxUses: 5 }, ...owner,
  })
  const redeemed = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: '编辑设备' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const cookieHeader = String(redeemed.headers['set-cookie']).split(';')[0]
  const guest = { headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9' }
  const session = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', ...guest })
  assert.equal(session.status, 200)
  assert.deepEqual(session.body.models, ['test-model', 'glm-image'])
  assert.deepEqual(session.body.editModels, ['test-model'])

  const generated = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: {
      mode: 'edit', model: 'test-model', prompt: 'make it snowy', size: '1:1', quality: 'auto', n: 1,
      image: `data:image/png;base64,${png}`, refName: 'photo.png',
    },
    ...guest,
  })
  assert.equal(generated.status, 200)
  assert.equal(generated.body.ok, true)
  assert.equal(captured.mode, 'edit')
  assert.equal(captured.image, `data:image/png;base64,${png}`)
  assert.equal(captured.refName, 'photo.png')
  assert.equal(captured.noCache, true)

  const missing = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { mode: 'edit', model: 'test-model', prompt: 'no reference', size: '1:1', quality: 'auto', n: 1 }, ...guest,
  })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.code, 'edit-image-missing')

  const unsupported = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { mode: 'edit', model: 'glm-image', prompt: 'edit', size: '1:1', quality: 'auto', n: 1, image: `data:image/png;base64,${png}` }, ...guest,
  })
  assert.equal(unsupported.status, 400)
  assert.equal(unsupported.body.code, 'edit-unsupported')

  const invalid = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { mode: 'edit', model: 'test-model', prompt: 'edit', size: '1:1', quality: 'auto', n: 1, image: 'not-an-image' }, ...guest,
  })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.code, 'edit-image-invalid')
})

test('guest portal hides guestVisible=false entries and guest generation is audited', async () => {
  const runtime = { run: async () => ({ images: [{ b64: png, mime: 'image/png', width: 1, height: 1 }] }), queue: { setConcurrency() {} } }
  const hidden = {
    ...galleryEntry,
    id: 'gallery-2',
    title: '私密标题',
    guestVisible: false,
    images: [{ url: '/api/dsh-imagegen/gallery/image/b.png', mime: 'image/png', width: 1, height: 1 }],
  }
  const routes = fixture({ runtime, galleryList: [galleryEntry, hidden] })
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const created = await invoke(routeOf(routes, REMOTE_INVITE_API.create), { body: { name: '生成', scope: 'generate', ttlHours: 1, maxUses: 1 }, ...owner })
  const redeemed = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: '访客' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const cookieHeader = String(redeemed.headers['set-cookie']).split(';')[0]
  const session = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9' })
  assert.deepEqual(session.body.gallery.map(entry => entry.id), ['gallery-1'])
  assert.equal(JSON.stringify(session.body).includes('私密标题'), false)

  const generated = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { model: 'test-model', prompt: 'sunset', size: '1:1', quality: 'auto', n: 1 },
    headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(generated.body.ok, true)
  const audit = await invoke(routeOf(routes, AUDIT_API.list), { body: { limit: 20 }, ...owner })
  const event = audit.body.events.find(item => item.action === 'invite.generate')
  assert.ok(event)
  assert.equal(event.actor, 'guest')
  assert.match(event.detail, /device=访客/)
  assert.match(event.detail, /model=test-model/)
  assert.match(event.detail, /n=1/)
})

test('owner visibility toggle validates input and writes an audit event', async () => {
  const calls = []
  const routes = fixture({
    galleryUpdateVisibility: async (id, visible) => {
      calls.push([id, visible])
      return [{ ...galleryEntry, ...visible ? {} : { guestVisible: false } }]
    },
  })
  const ok = await invoke(routeOf(routes, GALLERY_API.visibility), { body: { id: 'gallery-1', visible: false } })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.entries[0].guestVisible, false)
  assert.deepEqual(calls, [['gallery-1', false]])

  const bad = await invoke(routeOf(routes, GALLERY_API.visibility), { body: { id: 'gallery-1', visible: 'no' } })
  assert.equal(bad.body.ok, false)
  assert.equal(bad.body.code, 'bad-request')
  assert.equal(calls.length, 1)

  const audit = await invoke(routeOf(routes, AUDIT_API.list), { body: { limit: 20 } })
  assert.ok(audit.body.events.some(event => event.action === 'gallery.visibility' && event.detail.includes('visible=false')))
})

test('remote portal and guest routes fail closed when profile remote access is read-only', async () => {
  const routes = fixture({ mode: 'read-only' })
  const portal = await invoke(routeOf(routes, REMOTE_INVITE_API.portal), { method: 'GET', host: 'images.example', remoteAddress: '203.0.113.9' })
  assert.equal(portal.status, 403)
  const redeem = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), { body: { code: 'AAAA-BBBB-CCCC-DDDD' }, host: 'images.example', remoteAddress: '203.0.113.9' })
  assert.equal(redeem.status, 403)
  const owner = await invoke(routeOf(routes, REMOTE_INVITE_API.overview), { method: 'GET', host: 'localhost', remoteAddress: '127.0.0.1' })
  assert.equal(owner.status, 200)
  assert.equal(owner.body.trustedHost, false)
})

test('guest routes reject cross-site metadata', async () => {
  const routes = fixture()
  const result = await invoke(routeOf(routes, REMOTE_INVITE_API.session), {
    method: 'GET', headers: { 'sec-fetch-site': 'cross-site' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(result.status, 403)
})

test('manage scope manages invites/devices, downloads a gallery ZIP, and records audit events', async () => {
  const routes = fixture()
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const manageInvite = await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
    body: { name: '管理平板', scope: 'manage', ttlHours: 4, maxUses: 1 }, ...owner,
  })
  assert.equal(manageInvite.status, 200)
  const redeemed = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: manageInvite.body.code, name: '管理设备' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const cookieHeader = String(redeemed.headers['set-cookie']).split(';')[0]
  const guest = { headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9' }

  const overview = await invoke(routeOf(routes, REMOTE_INVITE_API.manage), { method: 'GET', ...guest })
  assert.equal(overview.status, 200)
  assert.equal(overview.body.ok, true)
  assert.equal(JSON.stringify(overview.body.audit).includes(manageInvite.body.code), false)
  assert.ok(overview.body.audit.some(event => event.action === 'invite-created' && event.name === '管理平板'))
  assert.ok(overview.body.audit.some(event => event.action === 'invite-redeemed' && event.name === '管理设备'))
  assert.equal(overview.body.audit.some(event => event.action === 'invite-redeemed' && event.actor === '管理设备'), true)

  const created = await invoke(routeOf(routes, REMOTE_INVITE_API.manageCreate), {
    body: { name: '管理设备创建', scope: 'read-only', ttlHours: 1, maxUses: 1 }, ...guest,
  })
  assert.equal(created.status, 200)
  assert.equal(created.body.ok, true)
  assert.match(created.body.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
  const createdInvite = created.body.overview.invites.find(item => item.name === '管理设备创建')
  assert.ok(createdInvite)

  const revoked = await invoke(routeOf(routes, REMOTE_INVITE_API.manageRevoke), {
    body: { inviteId: createdInvite.id }, ...guest,
  })
  assert.equal(revoked.status, 200)
  assert.equal(revoked.body.ok, true)
  assert.ok(revoked.body.overview.audit.some(event => event.action === 'invite-revoked' && event.name === '管理设备创建'))

  const zip = await invoke(routeOf(routes, REMOTE_INVITE_API.galleryZip), { method: 'GET', ...guest })
  assert.equal(zip.status, 200)
  assert.equal(zip.headers['content-type'], 'application/zip')
  assert.ok(zip.raw.subarray(0, 2).equals(Buffer.from('PK')))
  const selectedZip = await invoke(routeOf(routes, REMOTE_INVITE_API.galleryZip), {
    method: 'GET', url: `${REMOTE_INVITE_API.galleryZip}?files=a.png`, ...guest,
  })
  assert.equal(selectedZip.status, 200)
  assert.ok(selectedZip.raw.includes(Buffer.from('gallery-1-1.png')))
  const missingZip = await invoke(routeOf(routes, REMOTE_INVITE_API.galleryZip), {
    method: 'GET', url: `${REMOTE_INVITE_API.galleryZip}?files=missing.png`, ...guest,
  })
  assert.equal(missingZip.status, 404)
  assert.equal(missingZip.body.code, 'gallery-empty')

  const readOnly = await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
    body: { name: '只读', scope: 'read-only', ttlHours: 1, maxUses: 1 }, ...owner,
  })
  const readOnlyRedeem = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: readOnly.body.code, name: '只读设备' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const readOnlyCookie = String(readOnlyRedeem.headers['set-cookie']).split(';')[0]
  const denied = await invoke(routeOf(routes, REMOTE_INVITE_API.manage), {
    method: 'GET', headers: { cookie: readOnlyCookie }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'invite-no-manage')
})

test('guest daily quota and model allow-list limit session options and generation', async () => {
  let attempts = 0
  const runtime = {
    run: async () => {
      attempts += 1
      if (attempts === 1) throw new Error('upstream down')
      return { images: [{ b64: png, mime: 'image/png', width: 1, height: 1 }] }
    },
    queue: { setConcurrency() {} },
  }
  const routes = fixture({ runtime })
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const created = await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
    body: { name: '配额设备', scope: 'generate', ttlHours: 2, maxUses: 1, dailyQuota: 1, models: ['test-model'] }, ...owner,
  })
  assert.equal(created.body.invite.dailyQuota, 1)
  assert.deepEqual(created.body.invite.models, ['test-model'])
  const redeemed = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: '配额终端' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const cookieHeader = String(redeemed.headers['set-cookie']).split(';')[0]
  const guest = { headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9' }

  const session = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', ...guest })
  assert.equal(session.status, 200)
  assert.equal(session.body.device.dailyQuota, 1)
  assert.equal(session.body.device.remainingToday, 1)
  assert.deepEqual(session.body.device.models, ['test-model'])
  assert.deepEqual(session.body.models, ['test-model'])

  const generate = () => invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { model: 'test-model', prompt: 'a lighthouse', size: '1:1', quality: 'auto', n: 1 }, ...guest,
  })
  const failed = await generate()
  assert.equal(failed.status, 500)
  const retried = await generate()
  assert.equal(retried.status, 200)
  assert.equal(retried.body.ok, true)
  const blocked = await generate()
  assert.equal(blocked.status, 429)
  assert.equal(blocked.body.code, 'quota-exceeded')
  assert.equal(attempts, 2)

  const restricted = await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
    body: { name: '受限模型', scope: 'generate', ttlHours: 2, maxUses: 1, models: ['other-model'] }, ...owner,
  })
  const restrictedRedeem = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: restricted.body.code, name: '受限终端' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const restrictedCookie = String(restrictedRedeem.headers['set-cookie']).split(';')[0]
  const restrictedGuest = { headers: { cookie: restrictedCookie }, host: 'images.example', remoteAddress: '203.0.113.9' }
  const restrictedSession = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', ...restrictedGuest })
  assert.deepEqual(restrictedSession.body.models, [])
  const denied = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { model: 'test-model', prompt: 'blocked', size: '1:1', quality: 'auto', n: 1 }, ...restrictedGuest,
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'model-not-allowed')
})

test('guest total quota and size allow-list limit session options and generation', async () => {
  let attempts = 0
  const runtime = {
    run: async () => {
      attempts += 1
      return { images: [{ b64: png, mime: 'image/png', width: 1, height: 1 }] }
    },
    queue: { setConcurrency() {} },
  }
  const routes = fixture({ runtime })
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const created = await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
    body: {
      name: '总次数配额设备', scope: 'generate', ttlHours: 2, maxUses: 1,
      totalQuota: 1, sizes: ['1:1', 'bad-size'], models: ['test-model'],
    }, ...owner,
  })
  assert.equal(created.body.invite.totalQuota, 1)
  assert.deepEqual(created.body.invite.sizes, ['1:1'])
  const redeemed = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: '总次数终端' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const cookieHeader = String(redeemed.headers['set-cookie']).split(';')[0]
  const guest = { headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9' }

  const session = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', ...guest })
  assert.equal(session.status, 200)
  assert.equal(session.body.device.totalQuota, 1)
  assert.deepEqual(session.body.device.sizes, ['1:1'])
  assert.equal(session.body.device.remainingTotal, 1)
  assert.deepEqual(session.body.sizes, ['1:1'])

  const wrongSize = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { model: 'test-model', prompt: 'a lighthouse', size: '16:9', quality: 'auto', n: 1 }, ...guest,
  })
  assert.equal(wrongSize.status, 403)
  assert.equal(wrongSize.body.code, 'size-not-allowed')
  assert.equal(attempts, 0)

  const ok = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { model: 'test-model', prompt: 'a lighthouse', size: '1:1', quality: 'auto', n: 1 }, ...guest,
  })
  assert.equal(ok.status, 200)
  assert.equal(attempts, 1)

  const after = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', ...guest })
  assert.equal(after.body.device.usageTotal, 1)
  assert.equal(after.body.device.remainingTotal, 0)

  const blocked = await invoke(routeOf(routes, REMOTE_INVITE_API.generate), {
    body: { model: 'test-model', prompt: 'a lighthouse', size: '1:1', quality: 'auto', n: 1 }, ...guest,
  })
  assert.equal(blocked.status, 429)
  assert.equal(blocked.body.code, 'total-quota-exceeded')
  assert.equal(attempts, 1)
})

test('owner and manage scope can pause, resume, and set per-device limits', async () => {
  const routes = fixture()
  const owner = { host: 'localhost', remoteAddress: '127.0.0.1' }
  const created = await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
    body: { name: '受控终端', scope: 'generate', ttlHours: 2, maxUses: 1, dailyQuota: 1, models: ['test-model'], sizes: ['1:1', '16:9'] }, ...owner,
  })
  const redeemed = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: created.body.code, name: '被控设备' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const cookieHeader = String(redeemed.headers['set-cookie']).split(';')[0]
  const guest = { headers: { cookie: cookieHeader }, host: 'images.example', remoteAddress: '203.0.113.9' }
  const before = await invoke(routeOf(routes, REMOTE_INVITE_API.overview), { method: 'GET', ...owner })
  const device = before.body.devices.find(item => item.name === '被控设备')
  assert.ok(device)

  const paused = await invoke(routeOf(routes, REMOTE_INVITE_API.device), {
    body: { deviceId: device.id, paused: true }, ...owner,
  })
  assert.equal(paused.status, 200)
  assert.equal(paused.body.ok, true)
  assert.equal(paused.body.overview.devices.find(item => item.id === device.id).pausedAt !== undefined, true)
  const blockedSession = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', ...guest })
  assert.equal(blockedSession.status, 401)

  const resumed = await invoke(routeOf(routes, REMOTE_INVITE_API.device), {
    body: { deviceId: device.id, paused: false, dailyQuota: 3, totalQuota: 4 }, ...owner,
  })
  assert.equal(resumed.status, 200)
  const updated = resumed.body.overview.devices.find(item => item.id === device.id)
  assert.equal(updated.pausedAt, undefined)
  assert.equal(updated.dailyQuota, 3)
  assert.equal(updated.totalQuota, 4)
  assert.ok(resumed.body.overview.audit.some(event => event.action === 'device-paused' && event.name === '被控设备'))
  assert.ok(resumed.body.overview.audit.some(event => event.action === 'device-resumed' && event.name === '被控设备'))
  assert.ok(resumed.body.overview.audit.some(event => event.action === 'device-updated' && event.name === '被控设备'))
  const session = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', ...guest })
  assert.equal(session.status, 200)
  assert.equal(session.body.device.dailyQuota, 3)
  assert.equal(session.body.device.totalQuota, 4)
  assert.deepEqual(session.body.models, ['test-model'])
  assert.deepEqual(session.body.sizes, ['1:1', '16:9'])

  const scoped = await invoke(routeOf(routes, REMOTE_INVITE_API.device), {
    body: { deviceId: device.id, models: [], sizes: ['16:9'] }, ...owner,
  })
  assert.equal(scoped.body.ok, true, JSON.stringify(scoped.body))
  const scopedDevice = scoped.body.overview.devices.find(item => item.id === device.id)
  assert.deepEqual(scopedDevice.models, ['test-model'])
  assert.deepEqual(scopedDevice.sizes, ['16:9'])
  const scopedSession = await invoke(routeOf(routes, REMOTE_INVITE_API.session), { method: 'GET', ...guest })
  assert.deepEqual(scopedSession.body.models, ['test-model'])
  assert.deepEqual(scopedSession.body.sizes, ['16:9'])

  const reset = await invoke(routeOf(routes, REMOTE_INVITE_API.device), {
    body: { deviceId: device.id, sizes: [] }, ...owner,
  })
  assert.deepEqual(reset.body.overview.devices.find(item => item.id === device.id).sizes, ['1:1', '16:9'])

  const invalid = await invoke(routeOf(routes, REMOTE_INVITE_API.device), {
    body: { deviceId: device.id }, ...owner,
  })
  assert.equal(invalid.body.ok, false)
  assert.equal(invalid.body.code, 'bad-request')
  const missing = await invoke(routeOf(routes, REMOTE_INVITE_API.device), {
    body: { deviceId: 'missing', paused: true }, ...owner,
  })
  assert.equal(missing.body.ok, false)
  assert.equal(missing.body.code, 'device-not-found')

  const manageInvite = await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
    body: { name: '管理控制', scope: 'manage', ttlHours: 2, maxUses: 1 }, ...owner,
  })
  const manageRedeem = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: manageInvite.body.code, name: '管理控制设备' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const manageCookie = String(manageRedeem.headers['set-cookie']).split(';')[0]
  const manager = { headers: { cookie: manageCookie }, host: 'images.example', remoteAddress: '203.0.113.9' }
  const managed = await invoke(routeOf(routes, REMOTE_INVITE_API.manageDevice), {
    body: { deviceId: device.id, paused: true }, ...manager,
  })
  assert.equal(managed.status, 200)
  assert.equal(managed.body.ok, true)
  assert.equal(managed.body.overview.devices.find(item => item.id === device.id).pausedAt !== undefined, true)
  assert.ok(managed.body.overview.audit.some(event => event.action === 'device-paused' && event.actor === '管理控制设备'))

  const readOnly = await invoke(routeOf(routes, REMOTE_INVITE_API.redeem), {
    body: { code: (await invoke(routeOf(routes, REMOTE_INVITE_API.create), {
      body: { name: '只读控制', scope: 'read-only', ttlHours: 1, maxUses: 1 }, ...owner,
    })).body.code, name: '只读设备' }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  const readOnlyCookie = String(readOnly.headers['set-cookie']).split(';')[0]
  const denied = await invoke(routeOf(routes, REMOTE_INVITE_API.manageDevice), {
    body: { deviceId: device.id, paused: false },
    headers: { cookie: readOnlyCookie }, host: 'images.example', remoteAddress: '203.0.113.9',
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'invite-no-manage')
})
