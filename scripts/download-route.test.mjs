/** HTTP contract for host-side download saving and safe folder reveal. */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-download-routes-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')

after(async () => { await fs.rm(root, { recursive: true, force: true }) })

const routes = makeRoutes({
  settings: { describe: () => [], mutate: async () => {} },
  resolve: () => ({ apiUrl: '', apiKey: '' }),
})
const route = suffix => routes.find(item => item.path === `/api/dsh-imagegen/${suffix}` && item.kind === 'exact')

async function invoke(item, options = {}) {
  const chunks = options.body === undefined ? [] : [Buffer.isBuffer(options.body) ? options.body : Buffer.from(JSON.stringify(options.body))]
  const request = Object.assign(Readable.from(chunks), {
    headers: {
      host: 'localhost:3000',
      ...(options.headers ?? {}),
    },
    socket: { remoteAddress: '127.0.0.1' },
    method: options.method ?? 'POST',
    url: options.url ?? item.path,
  })
  let status
  let content
  await item.handler(request, { writeHead(value) { status = value }, end(value) { content = value } })
  return { status, body: JSON.parse(content) }
}

async function invokeRaw(item, options = {}) {
  const chunks = options.body === undefined ? [] : [Buffer.isBuffer(options.body) ? options.body : Buffer.from(JSON.stringify(options.body))]
  const request = Object.assign(Readable.from(chunks), {
    headers: { host: 'localhost:3000', ...(options.headers ?? {}) },
    socket: { remoteAddress: '127.0.0.1' },
    method: options.method ?? 'GET',
    url: options.url ?? item.path,
  })
  let status
  let headers = {}
  let content = Buffer.alloc(0)
  await item.handler(request, {
    writeHead(value, responseHeaders = {}) { status = value; headers = responseHeaders },
    end(value) { if (value !== undefined) content = Buffer.isBuffer(value) ? value : Buffer.from(String(value)) },
  })
  return { status, headers, body: content }
}

test('download routes save bytes to the configured host directory', async () => {
  const capabilities = route('download/capabilities')
  const save = route('download/save')
  assert.ok(capabilities && save)
  const directory = path.join(root, 'phone-downloads')
  const previous = process.env.DSH_IMAGE_DOWNLOAD_DIR
  process.env.DSH_IMAGE_DOWNLOAD_DIR = directory
  try {
    const capability = await invoke(capabilities, { method: 'GET' })
    assert.equal(capability.body.ok, true)
    assert.equal(capability.body.capable, true)
    assert.equal(capability.body.directory, directory)

    const saved = await invoke(save, {
      body: Buffer.from([9, 8, 7]),
      headers: { 'content-type': 'image/png' },
      url: `/api/dsh-imagegen/download/save?name=${encodeURIComponent('../报告.png')}`,
    })
    assert.equal(saved.body.ok, true)
    assert.equal(saved.body.fileName, '报告.png')
    assert.equal(saved.body.path, path.join(directory, '报告.png'))
    assert.deepEqual([...await fs.readFile(saved.body.path)], [9, 8, 7])

    const rejected = await invoke(save, {
      body: Buffer.from('{}'),
      headers: { 'content-type': 'application/javascript' },
    })
    assert.equal(rejected.status, 415)
    assert.equal(rejected.body.code, 'download-unsupported-type')
  } finally {
    if (previous === undefined) delete process.env.DSH_IMAGE_DOWNLOAD_DIR
    else process.env.DSH_IMAGE_DOWNLOAD_DIR = previous
  }
})

test('album route saves images only into the configured album directory', async () => {
  const album = route('download/album')
  assert.ok(album)
  const directory = path.join(root, 'album')
  const previous = process.env.DSH_IMAGE_ALBUM_DIR
  process.env.DSH_IMAGE_ALBUM_DIR = directory
  try {
    const saved = await invoke(album, {
      body: Buffer.from([4, 5, 6]),
      headers: { 'content-type': 'image/png' },
      url: `/api/dsh-imagegen/download/album?name=${encodeURIComponent('相册.png')}`,
    })
    assert.equal(saved.body.ok, true)
    assert.equal(saved.body.fileName, '相册.png')
    assert.equal(saved.body.path, path.join(directory, '相册.png'))
    assert.deepEqual([...await fs.readFile(saved.body.path)], [4, 5, 6])
    const rejected = await invoke(album, {
      body: Buffer.from('plain'),
      headers: { 'content-type': 'text/plain' },
    })
    assert.equal(rejected.status, 415)
    assert.equal(rejected.body.code, 'album-unsupported-type')
  } finally {
    if (previous === undefined) delete process.env.DSH_IMAGE_ALBUM_DIR
    else process.env.DSH_IMAGE_ALBUM_DIR = previous
  }
})

test('data-folder route reports a missing file manager without crashing', async () => {
  const open = route('data-folder/open')
  assert.ok(open)
  const previousPath = process.env.PATH
  process.env.PATH = ''
  try {
    const result = await invoke(open, { body: { folder: 'history' } })
    assert.equal(result.body.ok, true)
    assert.equal(result.body.opened, false)
    assert.ok(String(result.body.path).endsWith(path.join('dsh-imagegen', 'images')))
  } finally {
    process.env.PATH = previousPath
  }
})

test('data-folder list and file routes browse and download safely', async () => {
  const images = path.join(root, 'dsh-imagegen', 'images')
  await fs.mkdir(images, { recursive: true })
  await fs.writeFile(path.join(images, 'sample.png'), Buffer.from([1, 2, 3, 4]))
  const list = await invoke(route('data-folder/list'), { body: { folder: 'history' } })
  assert.equal(list.body.ok, true)
  assert.deepEqual(list.body.entries.map(entry => entry.name), ['sample.png'])
  const file = route('data-folder/file')
  const raw = await invokeRaw(file, { url: '/api/dsh-imagegen/data-folder/file?folder=history&path=sample.png' })
  assert.equal(raw.status, 200)
  assert.equal(raw.headers['content-type'], 'image/png')
  assert.match(String(raw.headers['content-disposition']), /attachment; filename\*=UTF-8''sample\.png/)
  assert.deepEqual([...raw.body], [1, 2, 3, 4])
  const missing = await invokeRaw(file, { url: '/api/dsh-imagegen/data-folder/file?folder=history&path=missing.png' })
  assert.equal(missing.status, 404)
  const traversal = await invokeRaw(file, { url: '/api/dsh-imagegen/data-folder/file?folder=history&path=../escape.png' })
  assert.equal(traversal.status, 400)
})
