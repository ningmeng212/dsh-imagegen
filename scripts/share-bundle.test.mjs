import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SHARE_BUNDLE_LIMITS,
  SHARE_BUNDLE_MAX_CHARS,
  ShareBundleError,
  buildShareBundle,
  mergeSharedCharacters,
  parseShareBundle,
  planRecipeImport,
  recipeSignature,
  shareBundleToJson,
} from '../src/client/share-bundle.ts'

const recipe = {
  id: 'r1',
  version: 1,
  name: 'Cat portrait',
  prompt: 'a cat',
  mode: 'text',
  model: 'm1',
  channelId: 'c1',
  size: 'auto',
  quality: 'auto',
  n: 1,
  detail: '',
  references: [],
  createdAt: 1,
  updatedAt: 2,
}

const kit = {
  id: 'k1',
  name: 'Studio',
  style: 'film',
  tone: 'warm',
  colors: ['#AABBCC'],
  fonts: ['Inter'],
  watermark: '©',
  updatedAt: 10,
}

const dataUrl = 'data:image/jpeg;base64,AAAA'
const card = {
  id: 'c1',
  name: 'Mia',
  description: 'same person',
  prompt: 'keep the same person',
  references: [{ name: 'front.jpg', dataUrl, bytes: 3 }],
  updatedAt: 20,
}

test('builds and parses a complete share bundle', () => {
  const bundle = buildShareBundle({ recipes: [recipe], brandKits: [kit], characterCards: [card], pluginVersion: '1.0.0' }, 100)
  assert.equal(bundle.schema, 'dsh-imagegen-share-bundle')
  assert.equal(bundle.version, 1)
  assert.equal(bundle.exportedAt, 100)
  assert.equal(bundle.pluginVersion, '1.0.0')
  const parsed = parseShareBundle(shareBundleToJson(bundle), SHARE_BUNDLE_MAX_CHARS, 200)
  assert.deepEqual(parsed.skipped, { recipes: 0, brandKits: 0, characterCards: 0 })
  assert.equal(parsed.bundle.recipes[0].name, 'Cat portrait')
  assert.equal(parsed.bundle.recipes[0].id, 'r1')
  assert.equal(parsed.bundle.recipes[0].createdAt, 1)
  assert.equal(parsed.bundle.brandKits[0].name, 'Studio')
  assert.equal(parsed.bundle.characterCards[0].references[0].name, 'front.jpg')
})

test('parsing skips invalid entries and counts them', () => {
  const input = JSON.stringify({
    schema: 'dsh-imagegen-share-bundle',
    version: 1,
    recipes: [recipe, { name: 'missing prompt' }],
    brandKits: [kit, { name: '   ' }],
    characterCards: [card, { name: 'bad ref', references: [{ dataUrl: 'https://example.test/x.png' }] }],
  })
  const parsed = parseShareBundle(input)
  assert.equal(parsed.bundle.recipes.length, 1)
  assert.equal(parsed.bundle.brandKits.length, 1)
  assert.equal(parsed.bundle.characterCards.length, 2)
  assert.deepEqual(parsed.bundle.characterCards[1].references, [])
  assert.deepEqual(parsed.skipped, { recipes: 1, brandKits: 1, characterCards: 0 })
})

test('rejects invalid, oversized and unsupported bundles', () => {
  assert.throws(() => parseShareBundle('not json'), error => error instanceof ShareBundleError && error.code === 'invalid-json')
  assert.throws(() => parseShareBundle(JSON.stringify({ schema: 'other', version: 1 })), error => error instanceof ShareBundleError && error.code === 'invalid-bundle')
  assert.throws(() => parseShareBundle('x', 0), error => error instanceof ShareBundleError && error.code === 'too-large')
  const bundle = buildShareBundle({ recipes: [recipe], brandKits: [], characterCards: [] })
  assert.throws(() => shareBundleToJson(bundle, 10), error => error instanceof ShareBundleError && error.code === 'too-large')
})

test('caps section lengths and counts dropped overflow', () => {
  const recipes = Array.from({ length: SHARE_BUNDLE_LIMITS.recipes + 2 }, (_, index) => ({ ...recipe, id: `r${index}`, name: `Recipe ${index}`, prompt: `prompt ${index}` }))
  const kits = Array.from({ length: SHARE_BUNDLE_LIMITS.brandKits + 1 }, (_, index) => ({ ...kit, id: `k${index}`, name: `Kit ${index}` }))
  const parsed = parseShareBundle(JSON.stringify({ schema: 'dsh-imagegen-share-bundle', version: 1, recipes, brandKits: kits, characterCards: [] }))
  assert.equal(parsed.bundle.recipes.length, SHARE_BUNDLE_LIMITS.recipes)
  assert.equal(parsed.bundle.brandKits.length, SHARE_BUNDLE_LIMITS.brandKits)
  assert.equal(parsed.skipped.recipes, 2)
  assert.equal(parsed.skipped.brandKits, 1)
})

test('build drops invalid local entries without failing the bundle', () => {
  const bundle = buildShareBundle({
    recipes: [recipe, { ...recipe, id: 'bad', prompt: '' }],
    brandKits: [kit, { name: '' }],
    characterCards: [card, { name: '' }],
  })
  assert.equal(bundle.recipes.length, 1)
  assert.equal(bundle.brandKits.length, 1)
  assert.equal(bundle.characterCards.length, 1)
})

test('planRecipeImport updates by id, creates new ids without host ids, and skips duplicates', () => {
  const existing = [{ ...recipe, createdAt: 1, updatedAt: 1 }]
  const plan = planRecipeImport(existing, [
    { ...recipe, id: 'other-host', createdAt: 1, updatedAt: 1 },
    { ...recipe, name: 'Cat portrait v2', createdAt: 1, updatedAt: 1 },
    { ...recipe, id: 'new-id', name: 'Dog portrait', prompt: 'a dog' },
    { ...recipe, id: 'bad', prompt: '' },
  ], 10)
  assert.equal(plan.duplicates, 1)
  assert.equal(plan.updates.length, 1)
  assert.equal(plan.updates[0].id, 'r1')
  assert.equal(plan.updates[0].name, 'Cat portrait v2')
  assert.equal(plan.creates.length, 1)
  assert.equal(plan.creates[0].name, 'Dog portrait')
  assert.equal('id' in plan.creates[0], false)
  assert.equal(plan.invalid, 1)
  assert.equal(plan.overLimit, 0)
})

test('planRecipeImport reports the recipe cap and signature reacts to changes', () => {
  const plan = planRecipeImport([], [
    { ...recipe, id: 'a' },
    { ...recipe, id: 'b', name: 'Second', prompt: 'another' },
  ], 1)
  assert.equal(plan.creates.length, 1)
  assert.equal(plan.overLimit, 1)
  assert.notEqual(recipeSignature(recipe), recipeSignature({ ...recipe, prompt: 'different' }))
})

test('mergeSharedCharacters replaces same ids, sorts by update time and caps length', () => {
  const merged = mergeSharedCharacters(
    [{ ...card, id: 'c1', updatedAt: 5, name: 'Old' }],
    [
      { ...card, id: 'c1', updatedAt: 10, name: 'New' },
      { ...card, id: 'c2', updatedAt: 20, name: 'Other', references: [] },
    ],
  )
  assert.equal(merged.length, 2)
  assert.equal(merged[0].id, 'c2')
  assert.equal(merged[1].name, 'New')
  const capped = mergeSharedCharacters([], Array.from({ length: SHARE_BUNDLE_LIMITS.characterCards + 2 }, (_, index) => ({ ...card, id: `c${index}`, updatedAt: index + 1 })))
  assert.equal(capped.length, SHARE_BUNDLE_LIMITS.characterCards)
})
