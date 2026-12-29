import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PIPELINE_STORAGE_KEY,
  createPipelineRecipe,
  loadPipelineRecipes,
  normalizePipelineRequest,
  normalizePipelineSteps,
  pipelineGenerateRequest,
  runPipelineRecipe,
  savePipelineRecipes,
  upsertPipelineRecipe,
} from '../src/client/pipeline.ts'

test('normalizePipelineRequest keeps text-generation fields only', () => {
  const request = normalizePipelineRequest({
    mode: 'edit',
    model: 'gpt-image-2',
    prompt: '  a cat  ',
    size: '1:1',
    quality: '2k',
    qualityTier: 'high',
    n: 12,
    detail: 'high',
    channelId: ' main ',
    image: 'data:image/png;base64,AAA',
    images: ['data:image/png;base64,BBB'],
    mask: 'data:image/png;base64,CCC',
  })
  assert.deepEqual(request, {
    mode: 'text',
    model: 'gpt-image-2',
    prompt: 'a cat',
    size: '1:1',
    quality: '2k',
    qualityTier: 'high',
    n: 4,
    detail: 'high',
    channelId: 'main',
  })
  const generated = pipelineGenerateRequest(createPipelineRecipe('cat', request, [], { now: 100, id: 'p1' }))
  assert.equal(generated.mode, 'text')
  assert.equal(generated.n, 4)
  assert.equal('image' in generated, false)
  assert.equal('mask' in generated, false)
})

test('autoRoute saves model auto without channelId', () => {
  const request = normalizePipelineRequest({ model: 'gpt-image-2', prompt: 'x', autoRoute: true, channelId: 'c1', size: 'auto', quality: 'auto', n: 1, detail: '' })
  assert.equal(request.model, 'auto')
  assert.equal(request.autoRoute, true)
  assert.equal(request.channelId, 'c1')
})

test('createPipelineRecipe requires name and prompt and normalizes steps', () => {
  assert.throws(() => createPipelineRecipe('', { model: 'm', prompt: 'p' }, []))
  assert.throws(() => createPipelineRecipe('n', { model: 'm', prompt: ' ' }, []))
  assert.throws(() => createPipelineRecipe('n', { model: '', prompt: 'p' }, []))
  const recipe = createPipelineRecipe('demo', { model: 'm', prompt: 'p', size: 'auto', quality: 'auto', n: 1, detail: '' }, [
    { kind: 'remove-background' },
    { kind: 'watermark', options: { text: '  brand  ', position: 'center', opacity: 9, size: 9 } },
    { kind: 'watermark', options: { text: 'x', position: 'tile', opacity: 0.2, size: 0.02 } },
    { kind: 'watermark', options: { text: 'y', position: 'tile', opacity: 0.2, size: 0.02 } },
  ], { now: 123, id: 'p1' })
  assert.equal(recipe.steps.length, 3)
  const watermark = recipe.steps[1]
  assert.equal(watermark?.kind, 'watermark')
  assert.equal(watermark?.options.text, 'brand')
  assert.equal(watermark?.options.opacity, 1)
  assert.equal(watermark?.options.size, 0.2)
  assert.deepEqual(normalizePipelineSteps([{ kind: 'watermark', options: { text: '' } }]), [])
})

test('pipeline recipes round-trip through bounded storage and tolerate corruption', () => {
  const storage = new Map()
  const fakeStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }
  let recipes = []
  for (let index = 0; index < 25; index += 1) {
    recipes = upsertPipelineRecipe(recipes, createPipelineRecipe(`p${index}`, { model: 'm', prompt: 'p' }, [], { now: 1000 + index, id: `id-${index}` }))
  }
  assert.equal(recipes.length, 20)
  const saved = savePipelineRecipes(recipes, fakeStorage)
  assert.equal(saved.length, 20)
  assert.equal(eligibleRoundTrip(fakeStorage), 20)
  fakeStorage.setItem(PIPELINE_STORAGE_KEY, '{not json')
  assert.deepEqual(loadPipelineRecipes(fakeStorage), [])
  fakeStorage.setItem(PIPELINE_STORAGE_KEY, JSON.stringify([{ id: 'bad', name: '', request: {} }]))
  assert.deepEqual(loadPipelineRecipes(fakeStorage), [])
})

function eligibleRoundTrip(storage) {
  return loadPipelineRecipes(storage).length
}

test('runPipelineRecipe generates once then applies remove-background and watermark in order', async () => {
  const recipe = createPipelineRecipe('demo', {
    model: 'gpt-image-2', prompt: 'a product', size: '1:1', quality: '2k', n: 2, detail: '', qualityTier: 'high',
  }, [
    { kind: 'remove-background' },
    { kind: 'watermark', options: { text: 'ACME', position: 'bottom-right', opacity: 0.5, size: 0.04 } },
  ], { now: 1, id: 'run' })
  const calls = []
  const generatedRequest = []
  const result = await runPipelineRecipe(recipe, {
    generate: async request => {
      generatedRequest.push(request)
      return { images: [{ b64: 'B64A', mime: 'image/png', width: 100, height: 100 }, { b64: 'B64B', mime: 'image/png' }] }
    },
    removeBackground: async src => { calls.push(`bg:${src}`); return src === 'data:image/png;base64,B64A' ? 'data:image/png;base64,CUT' : undefined },
    watermark: async (src, options) => { calls.push(`wm:${src}:${options.text}`); return { image: 'data:image/png;base64,MARKED', width: 120, height: 80 } },
  })
  assert.equal(generatedRequest.length, 1)
  assert.equal(generatedRequest[0].mode, 'text')
  assert.equal(generatedRequest[0].prompt, 'a product')
  assert.equal(generatedRequest[0].qualityTier, 'high')
  assert.equal(result.skippedBackground, 1)
  assert.equal(result.images.length, 2)
  assert.deepEqual(result.images[0], { b64: 'MARKED', mime: 'image/png', width: 120, height: 80 })
  assert.deepEqual(result.images[1], { b64: 'MARKED', mime: 'image/png', width: 120, height: 80 })
  assert.equal(calls[0], 'bg:data:image/png;base64,B64A')
  assert.equal(calls[1], 'wm:data:image/png;base64,CUT:ACME')
  assert.equal(calls[3], 'wm:data:image/png;base64,B64B:ACME')
})
