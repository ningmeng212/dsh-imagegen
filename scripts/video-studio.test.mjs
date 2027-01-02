import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'
import { resolveChannelProtocol, VIDEO_API } from '../src/protocol.ts'
import { generateVideo } from '../src/engine.ts'
import { setImageDataRoot } from '../src/image-storage-path.ts'
import { appendVideo, listVideos, readVideo, removeVideo } from '../src/video-store.ts'

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-video-'))
setImageDataRoot(tempRoot)
after(async () => {
  setImageDataRoot(undefined)
  await fs.rm(tempRoot, { recursive: true, force: true })
})

function listen(handler) {
  const server = http.createServer(handler)
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({
        origin: `http://127.0.0.1:${address.port}`,
        close: () => new Promise(done => { server.closeAllConnections?.(); server.close(() => { done() }) }),
      })
    })
  })
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}

test('video protocol detection resolves explicit and URL-inferred video channels', () => {
  assert.equal(resolveChannelProtocol('https://api.example.com/v1/videos', 'auto'), 'videos')
  assert.equal(resolveChannelProtocol('https://api.example.com/v1/videos/generations', 'auto'), 'videos')
  assert.equal(resolveChannelProtocol('https://api.example.com/v1', 'videos'), 'videos')
  assert.equal(resolveChannelProtocol('https://api.example.com/v1', 'auto'), 'images')
})

test('generateVideo submits a JSON job and downloads a direct video URL', async () => {
  const seen = []
  const clip = Buffer.from('fake-mp4-bytes-direct')
  const mock = await listen(async (req, res) => {
    seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization })
    if (req.method === 'POST' && req.url === '/v1/videos') {
      const body = JSON.parse((await readBody(req)).toString('utf8'))
      seen.push({ body })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ video_url: `${mock.origin}/files/clip.mp4` }))
      return
    }
    if (req.method === 'GET' && req.url === '/files/clip.mp4') {
      res.writeHead(200, { 'content-type': 'video/mp4' })
      res.end(clip)
      return
    }
    res.writeHead(404); res.end()
  })
  try {
    const result = await generateVideo(
      { apiUrl: `${mock.origin}/v1`, apiKey: 'sk-video', apiUrlFull: false, protocol: 'videos', channelName: '视频' },
      { model: 'sora-2', prompt: 'a cat surfing', size: '1280x720', seconds: '4' },
    )
    const submit = seen.find(item => item.body !== undefined)
    assert.equal(submit.body.model, 'sora-2')
    assert.equal(submit.body.prompt, 'a cat surfing')
    assert.equal(submit.body.size, '1280x720')
    assert.equal(submit.body.seconds, '4')
    assert.equal(seen[0].authorization, 'Bearer sk-video')
    assert.equal(result.video.b64, clip.toString('base64'))
    assert.equal(result.video.mime, 'video/mp4')
    assert.equal(result.model, 'sora-2')
  } finally {
    await mock.close()
  }
})

test('generateVideo uploads a first-frame reference as multipart form data', async () => {
  const seen = []
  const clip = Buffer.from('fake-webm-bytes-reference')
  const mock = await listen(async (req, res) => {
    if (req.method === 'POST' && req.url === '/v1/videos') {
      const body = await readBody(req)
      seen.push({ contentType: req.headers['content-type'], body: body.toString('latin1') })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ video_url: `${mock.origin}/files/clip.webm` }))
      return
    }
    if (req.method === 'GET' && req.url === '/files/clip.webm') {
      res.writeHead(200, { 'content-type': 'video/webm' })
      res.end(clip)
      return
    }
    res.writeHead(404); res.end()
  })
  try {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const result = await generateVideo(
      { apiUrl: `${mock.origin}/v1/videos`, apiKey: 'sk-video', apiUrlFull: true, protocol: 'videos', channelName: '视频' },
      { model: 'sora-2', prompt: 'animate this', seconds: '8', referenceImage: png },
    )
    assert.match(seen[0].contentType, /^multipart\/form-data;/)
    assert.match(seen[0].body, /name="input_reference"/)
    assert.match(seen[0].body, /filename="reference\.png"/)
    assert.match(seen[0].body, /name="seconds"\r\n\r\n8/)
    assert.equal(result.video.mime, 'video/webm')
    assert.equal(result.video.b64, clip.toString('base64'))
  } finally {
    await mock.close()
  }
})

test('generateVideo polls a queued job until it completes', async () => {
  const clip = Buffer.from('fake-polled-video')
  let polls = 0
  const mock = await listen((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/videos') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id: 'task-1', status: 'queued' }))
      return
    }
    if (req.method === 'GET' && req.url === '/v1/videos/task-1') {
      polls += 1
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id: 'task-1', status: 'completed', video_url: `${mock.origin}/files/clip.mp4` }))
      return
    }
    if (req.method === 'GET' && req.url === '/files/clip.mp4') {
      res.writeHead(200, { 'content-type': 'video/mp4' })
      res.end(clip)
      return
    }
    res.writeHead(404); res.end()
  })
  try {
    const result = await generateVideo(
      { apiUrl: `${mock.origin}/v1`, apiKey: 'sk-video', apiUrlFull: false, protocol: 'videos', channelName: '视频' },
      { model: 'sora-2', prompt: 'queued clip' },
    )
    assert.equal(polls, 1)
    assert.equal(result.video.b64, clip.toString('base64'))
    assert.equal(result.remoteId, 'task-1')
  } finally {
    await mock.close()
  }
})

test('video-store persists entries, serves bytes and removes files', async () => {
  const first = await appendVideo({ prompt: 'first clip', model: 'sora-2', mime: 'video/mp4', b64: Buffer.from('mp4-data').toString('base64'), size: '1280x720', seconds: '4' })
  assert.match(first.entry.url, /^\/api\/dsh-imagegen\/video\/file\//)
  assert.equal(first.videos.length, 1)
  const second = await appendVideo({ prompt: 'second clip', model: 'veo-3', mime: 'video/webm', b64: Buffer.from('webm-data').toString('base64') })
  assert.equal(second.videos.length, 2)
  const file = decodeURIComponent(second.entry.url.slice(VIDEO_API.file.length + 1))
  const stored = await readVideo(file)
  assert.equal(Buffer.from(stored.data).toString('utf8'), 'webm-data')
  assert.equal(stored.mime, 'video/webm')
  assert.equal(await readVideo('../escape.mp4'), undefined)
  assert.equal((await readVideo('missing.mp4')), undefined)
  const listed = await listVideos()
  assert.equal(listed.length, 2)
  assert.equal(listed[0].id, second.entry.id)
  const removed = await removeVideo(first.entry.id)
  assert.equal(removed.length, 1)
  assert.equal(await readVideo(decodeURIComponent(first.entry.url.slice(VIDEO_API.file.length + 1))), undefined)
})

function invoke(route, { method = 'POST', body, url } = {}) {
  const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  const request = Object.assign(Readable.from(payload), {
    headers: { host: 'localhost:3000', ...body === undefined ? {} : { 'content-type': 'application/json' } },
    socket: { remoteAddress: '127.0.0.1' },
    method,
    url: url ?? route.path,
  })
  return new Promise((resolve, reject) => {
    let status
    let headers
    const chunks = []
    const response = {
      writableEnded: false,
      on() { return response },
      writeHead(value, extra = {}) { status = value; headers = extra },
      end(value) {
        response.writableEnded = true
        if (value !== undefined) chunks.push(Buffer.isBuffer(value) ? value : Buffer.from(String(value)))
        resolve({ status, headers, body: Buffer.concat(chunks) })
      },
    }
    Promise.resolve(route.handler(request, response)).catch(reject)
  })
}

test('video routes generate, list, stream and remove clips', async () => {
  const clip = Buffer.from('route-video-bytes')
  const mock = await listen((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/videos') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ video_url: `${mock.origin}/files/clip.mp4` }))
      return
    }
    if (req.method === 'GET' && req.url === '/files/clip.mp4') {
      res.writeHead(200, { 'content-type': 'video/mp4' })
      res.end(clip)
      return
    }
    res.writeHead(404); res.end()
  })
  try {
    const { makeRoutes } = await import('../lib/index.js')
    const routes = makeRoutes({
      settings: { describe: () => [], mutate: async () => {} },
      resolve: () => ({ apiUrl: '', apiKey: '' }),
      resolveChannels: () => ({
        channels: [{ id: 'vc', preset: '', name: '视频', apiUrl: `${mock.origin}/v1`, apiUrlFull: false, apiKey: 'sk-route', protocol: 'videos', models: [{ alias: 'sora-2', id: 'sora-2' }] }],
        defaultChannelId: 'vc',
      }),
    })
    const exact = suffix => routes.find(item => item.kind === 'exact' && item.path === suffix)
    const generated = await invoke(exact(VIDEO_API.generate), { body: { prompt: 'route clip', model: 'sora-2', channelId: 'vc' } })
    const generatedBody = JSON.parse(generated.body.toString('utf8'))
    assert.equal(generatedBody.ok, true)
    assert.equal(generatedBody.entry.model, 'sora-2')
    assert.equal(generatedBody.videos.length, 1)

    const listed = await invoke(exact(VIDEO_API.list), { body: {} })
    const listedBody = JSON.parse(listed.body.toString('utf8'))
    assert.equal(listedBody.ok, true)
    assert.equal(listedBody.videos.length, 1)

    const fileRoute = routes.find(item => item.kind === 'prefix' && item.path === VIDEO_API.file)
    const fileName = decodeURIComponent(generatedBody.entry.url.slice(VIDEO_API.file.length + 1))
    const streamed = await invoke(fileRoute, { method: 'GET', url: `${VIDEO_API.file}/${fileName}` })
    assert.equal(streamed.status, 200)
    assert.equal(streamed.headers['content-type'], 'video/mp4')
    assert.equal(streamed.body.toString('utf8'), 'route-video-bytes')

    const removed = await invoke(exact(VIDEO_API.remove), { body: { id: generatedBody.entry.id } })
    const removedBody = JSON.parse(removed.body.toString('utf8'))
    assert.equal(removedBody.ok, true)
    assert.equal(removedBody.videos.length, 0)
  } finally {
    await mock.close()
  }
})
