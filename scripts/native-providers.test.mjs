import assert from 'node:assert/strict'
import test from 'node:test'
import { generateImage } from '../src/engine.ts'
import { describeModel } from '../src/model-catalog.ts'
import { IMAGE_PRESETS } from '../src/presets.ts'
import { isChannelProtocolPreference, isFalUrl, isStabilityUrl, resolveChannelProtocol } from '../src/protocol.ts'
import { channelModelSupportsEdit, upstreamEditReferenceLimit } from '../src/edit-reference-policy.ts'
import { falEditModel, falEndpoint, falImageSize, falRequestBody, stabilityAspectRatio, stabilityEndpoint, stabilityTarget } from '../src/native-providers.ts'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const image = `data:image/png;base64,${png}`
const bytes = new Uint8Array(Buffer.from(png, 'base64'))
const request = { mode: 'text', model: 'fal-ai/flux/dev', prompt: 'a cat', size: '16:9', quality: '2k', detail: '', n: 1 }

test('auto protocol recognizes Fal and Stability endpoints and explicit protocols', () => {
  assert.equal(resolveChannelProtocol('https://fal.run', 'auto'), 'fal')
  assert.equal(resolveChannelProtocol('https://api.stability.ai', 'auto'), 'stability')
  assert.equal(resolveChannelProtocol('https://relay.example/v1', 'fal'), 'fal')
  assert.equal(isFalUrl('https://fal.run/fal-ai'), true)
  assert.equal(isFalUrl('https://fal.media/files/x'), false)
  assert.equal(isStabilityUrl('https://api.stability.ai'), true)
  assert.equal(isChannelProtocolPreference('fal'), true)
  assert.equal(isChannelProtocolPreference('stability'), true)
})

test('Fal size, edit model, endpoint and request body map panel settings', () => {
  assert.deepEqual(falImageSize({ size: '16:9', quality: '2k' }), { width: 1536, height: 864 })
  assert.deepEqual(falImageSize({ size: '1:1', quality: '1k' }), { width: 1024, height: 1024 })
  assert.deepEqual(falImageSize({ size: 'auto', quality: '2k' }), undefined)
  assert.equal(falEditModel('fal-ai/flux/dev'), 'fal-ai/flux/dev/image-to-image')
  assert.equal(falEditModel('fal-ai/flux-pro/kontext'), 'fal-ai/flux-pro/kontext')
  assert.equal(falEndpoint('https://fal.run', 'fal-ai/flux/dev', 'text'), 'https://fal.run/fal-ai/flux/dev')
  assert.equal(falEndpoint('https://fal.run', 'fal-ai/flux/dev', 'edit'), 'https://fal.run/fal-ai/flux/dev/image-to-image')
  assert.equal(falEndpoint('https://relay/fal-ai', 'fal-ai/flux/dev', 'text'), 'https://relay/fal-ai/flux/dev')
  assert.deepEqual(falRequestBody(request), { prompt: 'a cat', num_images: 1, image_size: { width: 1536, height: 864 } })
  assert.deepEqual(falRequestBody({ ...request, mode: 'edit', image }), {
    prompt: 'a cat', num_images: 1, image_size: { width: 1536, height: 864 }, image_url: image, strength: 0.85,
  })
})

test('Stability targets, endpoints and aspect ratios map to stable-image API', () => {
  assert.deepEqual(stabilityTarget('stable-image-ultra'), { kind: 'ultra' })
  assert.deepEqual(stabilityTarget('sd3.5-large'), { kind: 'sd3', model: 'sd3.5-large' })
  assert.deepEqual(stabilityTarget('stable-diffusion-3.5-medium'), { kind: 'sd3', model: 'sd3.5-medium' })
  assert.equal(stabilityEndpoint('https://api.stability.ai', 'ultra'), 'https://api.stability.ai/v2beta/stable-image/generate/ultra')
  assert.equal(stabilityEndpoint('https://relay/v2beta', 'sd3'), 'https://relay/v2beta/stable-image/generate/sd3')
  assert.equal(stabilityAspectRatio('3:4'), '4:5')
  assert.equal(stabilityAspectRatio('16:9'), '16:9')
  assert.equal(stabilityAspectRatio('auto'), undefined)
})

test('Fal and Stability model families and presets expose edit capabilities', () => {
  assert.equal(describeModel('fal-ai/flux-pro/kontext').family, 'fal')
  assert.equal(describeModel('stable-image-ultra').family, 'stability')
  assert.equal(describeModel('sd3.5-large').family, 'stability')
  assert.equal(IMAGE_PRESETS.find(preset => preset.id === 'fal-ai')?.protocol, 'fal')
  assert.equal(IMAGE_PRESETS.find(preset => preset.id === 'stability-ai')?.protocol, 'stability')
  assert.equal(channelModelSupportsEdit('fal-ai/flux/dev', { apiUrl: 'https://fal.run', protocol: 'fal' }), true)
  assert.equal(channelModelSupportsEdit('stable-image-ultra', { apiUrl: 'https://api.stability.ai', protocol: 'stability' }), false)
  assert.equal(channelModelSupportsEdit('sd3.5-large', { apiUrl: 'https://api.stability.ai', protocol: 'stability' }), true)
  assert.equal(upstreamEditReferenceLimit('fal-ai/flux/dev', { apiUrl: 'https://fal.run', protocol: 'fal' }), 1)
  assert.equal(upstreamEditReferenceLimit('sd3.5-large', { apiUrl: 'https://api.stability.ai', protocol: 'stability' }), 1)
})

test('Fal sync channel posts JSON and downloads the returned image URL', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).startsWith('https://fal.run/')) {
      return Response.json({ images: [{ url: 'https://cdn.example/out.png' }] })
    }
    return new Response(bytes, { headers: { 'content-type': 'image/png' } })
  })
  const result = await generateImage({ apiUrl: 'https://fal.run', apiKey: 'fal-key', protocol: 'fal' }, request)
  assert.equal(calls[0].url, 'https://fal.run/fal-ai/flux/dev')
  assert.equal(calls[0].init.headers.authorization, 'Key fal-key')
  assert.deepEqual(JSON.parse(calls[0].init.body), { prompt: 'a cat', num_images: 1, image_size: { width: 1536, height: 864 } })
  assert.equal(calls[1].url, 'https://cdn.example/out.png')
  assert.equal(result.images[0].b64, png)
  assert.equal(result.images[0].mime, 'image/png')
})

test('Fal edit endpoint uses the image-to-image suffix and inline image data', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), init })
    return Response.json({ images: [{ b64_json: png }] })
  })
  const result = await generateImage(
    { apiUrl: 'https://fal.run', apiKey: 'fal-key', protocol: 'fal' },
    { ...request, mode: 'edit', image },
  )
  assert.equal(calls[0].url, 'https://fal.run/fal-ai/flux/dev/image-to-image')
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    prompt: 'a cat', num_images: 1, image_size: { width: 1536, height: 864 }, image_url: image, strength: 0.85,
  })
  assert.equal(result.images[0].b64, png)
})

test('Stability channel sends multipart form and decodes JSON image', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), init })
    return Response.json({ image: png, finish_reason: 'SUCCESS' })
  })
  const result = await generateImage({ apiUrl: 'https://api.stability.ai', apiKey: 'st-key', protocol: 'stability' }, { ...request, model: 'stable-image-ultra' })
  assert.equal(calls[0].url, 'https://api.stability.ai/v2beta/stable-image/generate/ultra')
  assert.equal(calls[0].init.headers.authorization, 'Bearer st-key')
  assert.equal(await calls[0].init.body.get('prompt'), 'a cat')
  assert.equal(await calls[0].init.body.get('aspect_ratio'), '16:9')
  assert.equal(await calls[0].init.body.get('output_format'), 'png')
  assert.equal(result.images[0].b64, png)
})

test('Stability SD3.5 edit sends mode, model, reference file and strength', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), init })
    return Response.json({ image: png })
  })
  await generateImage(
    { apiUrl: 'https://api.stability.ai', apiKey: 'st-key', protocol: 'stability' },
    { ...request, mode: 'edit', model: 'sd3.5-large', image },
  )
  assert.equal(calls[0].url, 'https://api.stability.ai/v2beta/stable-image/generate/sd3')
  assert.equal(await calls[0].init.body.get('model'), 'sd3.5-large')
  assert.equal(await calls[0].init.body.get('mode'), 'image-to-image')
  assert.equal(await calls[0].init.body.get('strength'), '0.75')
  assert.ok(calls[0].init.body.get('image') instanceof File)
})

test('native providers reject unsupported masks and Stability Ultra edits', async () => {
  await assert.rejects(
    generateImage({ apiUrl: 'https://fal.run', apiKey: 'k', protocol: 'fal' }, { ...request, mode: 'edit', image, mask: image }),
    error => error.code === 'mask-unsupported',
  )
  await assert.rejects(
    generateImage({ apiUrl: 'https://api.stability.ai', apiKey: 'k', protocol: 'stability' }, { ...request, mode: 'edit', model: 'stable-image-ultra', image }),
    error => error.code === 'edit-unsupported',
  )
})
