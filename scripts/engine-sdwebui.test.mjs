import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { generateImage } from '../src/engine.ts'
import { listImageModels } from '../src/prompt-enhancer.ts'
import { PLUGIN_VERSION, isChannelProtocolPreference, isSdWebUiUrl, resolveChannelProtocol } from '../src/protocol.ts'
import { channelModelSupportsEdit, upstreamEditReferenceLimit } from '../src/edit-reference-policy.ts'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const image = `data:image/png;base64,${png}`
const upstream = { apiUrl: 'http://127.0.0.1:7860', apiKey: '', protocol: 'sdwebui' }
const request = { mode: 'text', model: 'sdxl-base', prompt: 'a cat', size: '16:9', quality: '2k', detail: '', n: 1 }

function capture(t) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers, body: init?.body === undefined ? undefined : JSON.parse(init.body) })
    return Response.json({ images: [png] })
  })
  return calls
}

test('auto protocol recognizes local SD WebUI URLs and explicit sdwebui', () => {
  assert.equal(resolveChannelProtocol('http://127.0.0.1:7860', 'auto'), 'sdwebui')
  assert.equal(resolveChannelProtocol('http://localhost:7860/', 'auto'), 'sdwebui')
  assert.equal(resolveChannelProtocol('http://192.168.1.5:7860/sdapi/v1', 'auto'), 'sdwebui')
  assert.equal(resolveChannelProtocol('https://relay.example/v1', 'sdwebui'), 'sdwebui')
  assert.equal(resolveChannelProtocol('http://127.0.0.1:8080', 'auto'), 'images')
  assert.equal(isSdWebUiUrl('http://127.0.0.1:7860'), true)
  assert.equal(isSdWebUiUrl('http://127.0.0.1:8080/sdapi/v1'), true)
  assert.equal(isSdWebUiUrl('https://relay.example/v1'), false)
  assert.equal(isChannelProtocolPreference('sdwebui'), true)
})

test('SD WebUI txt2img maps size and quality without requiring an API key', async t => {
  const calls = capture(t)
  const result = await generateImage(upstream, request)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://127.0.0.1:7860/sdapi/v1/txt2img')
  assert.equal(calls[0].headers.authorization, undefined)
  assert.equal(calls[0].body.prompt, 'a cat')
  assert.equal(calls[0].body.width, 1536)
  assert.equal(calls[0].body.height, 864)
  assert.equal(calls[0].body.steps, 32)
  assert.deepEqual(calls[0].body.override_settings, { sd_model_checkpoint: 'sdxl-base' })
  assert.equal(calls[0].body.batch_size, 1)
  assert.equal(calls[0].body.n_iter, 1)
  assert.equal(result.images.length, 1)
  assert.equal(result.images[0].b64, png)
  assert.equal(result.images[0].mime, 'image/png')
})

test('SD WebUI img2img sends one init image and accepts a /sdapi/v1 or full endpoint', async t => {
  const calls = capture(t)
  const result = await generateImage(
    { ...upstream, apiUrl: 'http://127.0.0.1:7860/sdapi/v1', apiKey: 'user:pass' },
    { ...request, mode: 'edit', image, size: '1:1', quality: '1k' },
  )
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://127.0.0.1:7860/sdapi/v1/img2img')
  assert.equal(calls[0].headers.authorization, `Basic ${Buffer.from('user:pass').toString('base64')}`)
  assert.deepEqual(calls[0].body.init_images, [image])
  assert.equal(calls[0].body.denoising_strength, 0.75)
  assert.equal(calls[0].body.width, 1024)
  assert.equal(calls[0].body.height, 1024)
  assert.equal(result.images[0].mime, 'image/png')
  await generateImage({ ...upstream, apiUrl: 'http://127.0.0.1:7860/sdapi/v1/txt2img' }, request)
  assert.equal(calls.at(-1).url, 'http://127.0.0.1:7860/sdapi/v1/txt2img')
})

test('SD WebUI edit rejects more than one reference and native masks', async () => {
  const sd = { apiUrl: 'http://127.0.0.1:7860', protocol: 'sdwebui' }
  assert.equal(upstreamEditReferenceLimit('sdxl-base', sd), 1)
  assert.equal(channelModelSupportsEdit('sdxl-base', sd), true)
  await assert.rejects(
    generateImage(upstream, { ...request, mode: 'edit', image, images: [image] }),
    error => error.code === 'edit-too-many-references',
  )
  await assert.rejects(
    generateImage(upstream, { ...request, mode: 'edit', image, mask: image }),
    error => error.code === 'mask-unsupported',
  )
})

test('SD WebUI model discovery calls sd-models and returns checkpoint titles', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(String(url))
    return Response.json([
      { title: 'zeta.safetensors [abc]', model_name: 'zeta', hash: 'abc' },
      { title: 'alpha.safetensors [def]', model_name: 'alpha', hash: 'def' },
      { model_name: 'nameless' },
      { unrecognized: true },
    ])
  })
  const models = await listImageModels({ apiUrl: 'http://127.0.0.1:7860', apiKey: '', protocol: 'sdwebui' })
  assert.deepEqual(calls, ['http://127.0.0.1:7860/sdapi/v1/sd-models'])
  assert.deepEqual(models, ['alpha.safetensors [def]', 'nameless', 'zeta.safetensors [abc]'])
})

test('SD WebUI model discovery sends Basic auth for --api-auth credentials', async t => {
  const headers = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    headers.push(init?.headers)
    return Response.json([{ title: 'sdxl.safetensors [abc]' }])
  })
  await listImageModels({ apiUrl: 'http://127.0.0.1:7860', apiKey: 'user:pass', protocol: 'sdwebui' })
  assert.equal(headers[0].authorization, `Basic ${Buffer.from('user:pass').toString('base64')}`)
})

test('shared PLUGIN_VERSION stays in sync with package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(PLUGIN_VERSION, pkg.version)
})
