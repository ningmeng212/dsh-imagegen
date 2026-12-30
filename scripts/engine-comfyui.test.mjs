import assert from 'node:assert/strict'
import test from 'node:test'
import { generateImage } from '../src/engine.ts'
import { listImageModels } from '../src/prompt-enhancer.ts'
import { isChannelProtocolPreference, isComfyUiUrl, isLocalImageProtocol, resolveChannelProtocol } from '../src/protocol.ts'
import { channelModelSupportsEdit, upstreamEditReferenceLimit } from '../src/edit-reference-policy.ts'
import { COMFYUI_WORKFLOW_PRESETS, buildComfyUiImg2ImgWorkflow, buildComfyUiWorkflow, comfyUiBaseUrl, comfyUiHistoryError, comfyUiHistoryImages, comfyUiSize, renderComfyUiWorkflow } from '../src/comfyui.ts'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const upstream = { apiUrl: 'http://127.0.0.1:8188', apiKey: '', protocol: 'comfyui' }
const request = { mode: 'text', model: 'sdxl-base.safetensors', prompt: 'a cat', size: '16:9', quality: '2k', detail: '', n: 1 }

test('ComfyUI protocol detection and URL helpers', () => {
  assert.equal(resolveChannelProtocol('http://127.0.0.1:8188', 'auto'), 'comfyui')
  assert.equal(resolveChannelProtocol('http://localhost:8188/prompt', 'auto'), 'comfyui')
  assert.equal(resolveChannelProtocol('https://relay.example/v1', 'comfyui'), 'comfyui')
  assert.equal(resolveChannelProtocol('http://127.0.0.1:8080', 'auto'), 'images')
  assert.equal(isComfyUiUrl('http://127.0.0.1:8188/view?filename=a.png'), true)
  assert.equal(isChannelProtocolPreference('comfyui'), true)
  assert.equal(isLocalImageProtocol('comfyui'), true)
  assert.equal(comfyUiBaseUrl('http://127.0.0.1:8188/prompt'), 'http://127.0.0.1:8188')
  assert.equal(comfyUiBaseUrl('http://127.0.0.1:8188/history/abc'), 'http://127.0.0.1:8188')
  assert.deepEqual(comfyUiSize({ size: '16:9', quality: '2k' }), { width: 1536, height: 864 })
})

test('ComfyUI workflow maps model, size and quality', () => {
  const workflow = buildComfyUiWorkflow(request, 'sdxl-base.safetensors', { seed: 42 })
  assert.equal(workflow['4'].inputs.ckpt_name, 'sdxl-base.safetensors')
  assert.equal(workflow['6'].inputs.text, 'a cat')
  assert.equal(workflow['5'].inputs.width, 1536)
  assert.equal(workflow['5'].inputs.height, 864)
  assert.equal(workflow['3'].inputs.steps, 32)
  assert.equal(workflow['3'].inputs.seed, 42)
})

test('ComfyUI history parsing reads image refs and execution errors', () => {
  const history = {
    p1: {
      outputs: {
        '9': { images: [{ filename: 'a.png', subfolder: 'out', type: 'output' }, { filename: 'a.png', subfolder: 'out', type: 'output' }] },
        '10': { images: [{ filename: 'b.png', subfolder: '', type: 'output' }] },
      },
      status: { status_str: 'success', completed: true },
    },
  }
  assert.deepEqual(comfyUiHistoryImages(history, 'p1'), [
    { filename: 'a.png', subfolder: 'out', type: 'output' },
    { filename: 'b.png', subfolder: '', type: 'output' },
  ])
  assert.equal(comfyUiHistoryError(history, 'p1'), undefined)
  assert.equal(comfyUiHistoryError({ p1: { status: { status_str: 'error', messages: [['execution_error', { data: { exception_message: 'OOM' } }]] } } }, 'p1'), 'OOM')
})

test('ComfyUI txt2img submits a workflow, polls history and downloads /view', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = String(url)
    calls.push({ url: target, headers: init?.headers, body: init?.body === undefined ? undefined : JSON.parse(init.body) })
    if (target.endsWith('/prompt')) return Response.json({ prompt_id: 'p1' })
    if (target.includes('/history/p1')) return Response.json({ p1: { outputs: { '9': { images: [{ filename: 'cat.png', subfolder: '', type: 'output' }] } } } })
    if (target.includes('/view?')) return new Response(Buffer.from(png, 'base64'), { status: 200, headers: { 'content-type': 'image/png' } })
    throw new Error(`unexpected ${target}`)
  })
  const result = await generateImage(upstream, request)
  assert.equal(calls.length, 3)
  assert.equal(calls[0].url, 'http://127.0.0.1:8188/prompt')
  assert.equal(calls[0].body.prompt['4'].inputs.ckpt_name, 'sdxl-base.safetensors')
  assert.equal(calls[0].body.prompt['5'].inputs.width, 1536)
  assert.equal(calls[1].url, 'http://127.0.0.1:8188/history/p1')
  assert.equal(calls[2].url, 'http://127.0.0.1:8188/view?filename=cat.png&subfolder=&type=output')
  assert.equal(result.images.length, 1)
  assert.equal(result.images[0].b64, png)
  assert.equal(result.images[0].mime, 'image/png')
})

test('ComfyUI model discovery reads CheckpointLoaderSimple and supports single-reference edits', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(String(url))
    return Response.json({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['zeta.safetensors', 'alpha.ckpt'], {}] } } } })
  })
  const models = await listImageModels({ apiUrl: 'http://127.0.0.1:8188/prompt', apiKey: '', protocol: 'comfyui' })
  assert.deepEqual(calls, ['http://127.0.0.1:8188/object_info/CheckpointLoaderSimple'])
  assert.deepEqual(models, ['alpha.ckpt', 'zeta.safetensors'])
  const comfy = { apiUrl: 'http://127.0.0.1:8188', protocol: 'comfyui' }
  assert.equal(channelModelSupportsEdit('sdxl-base.safetensors', comfy), true)
  assert.equal(upstreamEditReferenceLimit('sdxl-base.safetensors', comfy), 1)
})

test('ComfyUI img2img uploads one reference and uses the built-in img2img workflow', async t => {
  const calls = []
  let uploadForm
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = String(url)
    calls.push({ url: target, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
    if (target.endsWith('/upload/image')) { uploadForm = init?.body; return Response.json({ name: 'ref.png', subfolder: '', type: 'input' }) }
    if (target.endsWith('/prompt')) return Response.json({ prompt_id: 'p2' })
    if (target.includes('/history/p2')) return Response.json({ p2: { outputs: { '9': { images: [{ filename: 'edited.png', subfolder: '', type: 'output' }] } } } })
    if (target.includes('/view?')) return new Response(Buffer.from(png, 'base64'), { status: 200, headers: { 'content-type': 'image/png' } })
    throw new Error(`unexpected ${target}`)
  })
  const result = await generateImage(upstream, { ...request, mode: 'edit', image: `data:image/png;base64,${png}` })
  assert.equal(result.images.length, 1)
  assert.ok(uploadForm instanceof FormData)
  assert.equal(uploadForm.get('type'), 'input')
  assert.equal(calls[0].url, 'http://127.0.0.1:8188/upload/image')
  const submit = calls.find(call => call.url.endsWith('/prompt'))
  assert.equal(submit.body.prompt['10'].inputs.image, 'ref.png')
  assert.equal(submit.body.prompt['11'].class_type, 'VAEEncode')
  assert.equal(submit.body.prompt['3'].inputs.denoise, 0.65)
  assert.equal(submit.body.prompt['3'].inputs.latent_image[0], '11')
})

test('ComfyUI built-in workflow presets are valid and cover txt2img, img2img and upscale', () => {
  assert.deepEqual(COMFYUI_WORKFLOW_PRESETS.map(item => item.id), ['txt2img', 'img2img', 'upscale'])
  for (const preset of COMFYUI_WORKFLOW_PRESETS) {
    const parsed = JSON.parse(preset.template)
    assert.ok(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed))
  }
  const template = COMFYUI_WORKFLOW_PRESETS.find(item => item.id === 'img2img').template
  const rendered = renderComfyUiWorkflow(template, request, 'sdxl-base.safetensors', { image: 'ref.png', denoise: 0.5, seed: 9 })
  assert.equal(rendered['10'].inputs.image, 'ref.png')
  assert.equal(rendered['3'].inputs.denoise, 0.5)
  assert.equal(rendered['3'].inputs.seed, 9)
  const built = buildComfyUiImg2ImgWorkflow(request, 'm', { image: 'x.png', denoise: 0.4 })
  assert.equal(built['10'].inputs.image, 'x.png')
  assert.equal(built['3'].inputs.denoise, 0.4)
})

test('ComfyUI custom workflow renders placeholders and rejects invalid templates', async t => {
  const template = JSON.stringify({
    '1': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: '{{prompt}} with {{model}}',
        negative: '{{negative}}',
        seed: '{{seed}}',
        steps: ' {{steps}} ',
        cfg: '{{cfg}}',
        sampler: '{{sampler}}',
        scheduler: '{{scheduler}}',
        width: '{{width}}',
        height: '{{height}}',
        filename_prefix: '{{prompt}}',
      },
    },
    '2': { class_type: 'SaveImage', inputs: { images: ['1', 0], batch_size: 1 } },
  })
  const rendered = renderComfyUiWorkflow(template, request, 'sdxl-base.safetensors', {
    seed: 7, steps: 20, cfg: 5, sampler: 'dpmpp_2m', scheduler: 'karras', negativePrompt: 'blurry',
  })
  assert.equal(rendered['1'].inputs.text, 'a cat with sdxl-base.safetensors')
  assert.equal(rendered['1'].inputs.negative, 'blurry')
  assert.equal(rendered['1'].inputs.seed, 7)
  assert.equal(rendered['1'].inputs.steps, 20)
  assert.equal(rendered['1'].inputs.cfg, 5)
  assert.equal(rendered['1'].inputs.sampler, 'dpmpp_2m')
  assert.equal(rendered['1'].inputs.scheduler, 'karras')
  assert.equal(rendered['1'].inputs.width, 1536)
  assert.equal(rendered['1'].inputs.height, 864)
  assert.equal(rendered['1'].inputs.filename_prefix, 'a cat')
  assert.deepEqual(renderComfyUiWorkflow('{"5":{"inputs":{"width":640}}}', request, 'ignored'), { '5': { inputs: { width: 640 } } })
  assert.throws(() => renderComfyUiWorkflow('{', request, 'm'), /有效的 JSON/)
  assert.throws(() => renderComfyUiWorkflow('[]', request, 'm'), /JSON 对象/)

  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const target = String(url)
    calls.push({ url: target, body: init?.body === undefined ? undefined : JSON.parse(init.body) })
    if (target.endsWith('/prompt')) return Response.json({ prompt_id: 'p1' })
    if (target.includes('/history/p1')) return Response.json({ p1: { outputs: { '2': { images: [{ filename: 'a.png', subfolder: '', type: 'output' }] } } } })
    if (target.includes('/view?')) return new Response(Buffer.from(png, 'base64'), { status: 200, headers: { 'content-type': 'image/png' } })
    throw new Error(`unexpected ${target}`)
  })
  const result = await generateImage({ ...upstream, comfyWorkflow: template }, request)
  assert.equal(result.images.length, 1)
  assert.equal(calls[0].body.prompt['1'].inputs.text, 'a cat with sdxl-base.safetensors')
  assert.equal(typeof calls[0].body.prompt['1'].inputs.seed, 'number')
  assert.equal(calls[0].body.prompt['1'].inputs.steps, 32)
  assert.equal(calls[0].body.prompt['2'].inputs.batch_size, 1)

  await assert.rejects(
    generateImage({ ...upstream, comfyWorkflow: '{' }, request),
    error => error.code === 'invalid-comfyui-workflow' && /自定义工作流无效/.test(error.message),
  )
})
