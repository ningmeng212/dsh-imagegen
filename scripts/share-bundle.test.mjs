import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SHARE_BUNDLE_LIMITS,
  SHARE_BUNDLE_MAX_CHARS,
  SHARE_BUNDLE_URL_MAX_CHARS,
  ShareBundleError,
  buildShareBundle,
  fetchShareBundleFromUrl,
  mergeSharedCharacters,
  parseShareBundle,
  parseShareBundleUrl,
  planBrandKitImport,
  planCharacterCardImport,
  planRecipeImport,
  planShareBundleImport,
  recipeSignature,
  shareBundleChecksum,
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

const thumbnail = 'data:image/png;base64,iVBORw0KGgo='

test('builds and parses a complete share bundle with a checksum', () => {
  const bundle = buildShareBundle({ recipes: [recipe], brandKits: [kit], characterCards: [card], pluginVersion: '1.0.0', thumbnail }, 100)
  assert.equal(bundle.schema, 'dsh-imagegen-share-bundle')
  assert.equal(bundle.version, 4)
  assert.equal(bundle.exportedAt, 100)
  assert.equal(bundle.pluginVersion, '1.0.0')
  assert.equal(bundle.thumbnail, thumbnail)
  assert.match(bundle.checksum, /^crc32-[0-9a-f]{8}$/)
  assert.equal(bundle.checksum, shareBundleChecksum({ ...bundle, checksum: undefined }))
  const parsed = parseShareBundle(shareBundleToJson(bundle), SHARE_BUNDLE_MAX_CHARS, 200)
  assert.deepEqual(parsed.skipped, { recipes: 0, brandKits: 0, characterCards: 0 })
  assert.equal(parsed.migratedFrom, undefined)
  assert.equal(parsed.bundle.checksum, bundle.checksum)
  assert.equal(parsed.bundle.recipes[0].name, 'Cat portrait')
  assert.equal(parsed.bundle.recipes[0].id, 'r1')
  assert.equal(parsed.bundle.recipes[0].createdAt, 1)
  assert.equal(parsed.bundle.brandKits[0].name, 'Studio')
  assert.equal(parsed.bundle.characterCards[0].references[0].name, 'front.jpg')
  assert.equal(parsed.bundle.thumbnail, thumbnail)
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
  assert.equal(parsed.migratedFrom, 1)
  assert.equal(parsed.bundle.version, 4)
  assert.equal(parsed.bundle.recipes.length, 1)
  assert.equal(parsed.bundle.brandKits.length, 1)
  assert.equal(parsed.bundle.characterCards.length, 2)
  assert.deepEqual(parsed.bundle.characterCards[1].references, [])
  assert.deepEqual(parsed.skipped, { recipes: 1, brandKits: 1, characterCards: 0 })
})

test('migrates v1 bundles and rejects tampered or checksum-less v2 bundles', () => {
  const v1 = JSON.stringify({
    schema: 'dsh-imagegen-share-bundle',
    version: 1,
    exportedAt: 10,
    recipes: [recipe],
    brandKits: [kit],
    characterCards: [card],
  })
  const migrated = parseShareBundle(v1, SHARE_BUNDLE_MAX_CHARS, 300)
  assert.equal(migrated.migratedFrom, 1)
  assert.equal(migrated.bundle.version, 4)
  assert.match(migrated.bundle.checksum, /^crc32-[0-9a-f]{8}$/)

  const base = buildShareBundle({ recipes: [recipe], brandKits: [kit], characterCards: [card] })
  const legacyPayload = {
    schema: base.schema,
    version: 2,
    exportedAt: base.exportedAt,
    ...(base.pluginVersion === undefined ? {} : { pluginVersion: base.pluginVersion }),
    ...(base.thumbnail === undefined ? {} : { thumbnail: base.thumbnail }),
    recipes: base.recipes,
    brandKits: base.brandKits,
    characterCards: base.characterCards,
  }
  const legacyV2 = { ...legacyPayload, checksum: shareBundleChecksum(legacyPayload) }
  const migratedV2 = parseShareBundle(JSON.stringify(legacyV2))
  assert.equal(migratedV2.migratedFrom, 2)
  assert.equal(migratedV2.bundle.version, 4)
  assert.equal('comfyWorkflows' in migratedV2.bundle, false)
  assert.equal(migratedV2.bundle.recipes[0].name, 'Cat portrait')

  const legacyV3Payload = {
    schema: base.schema,
    version: 3,
    exportedAt: base.exportedAt,
    ...(base.pluginVersion === undefined ? {} : { pluginVersion: base.pluginVersion }),
    ...(base.thumbnail === undefined ? {} : { thumbnail: base.thumbnail }),
    recipes: base.recipes,
    brandKits: base.brandKits,
    characterCards: base.characterCards,
    comfyWorkflows: [{ id: 'old-workflow', name: 'Old workflow', workflow: '{}', updatedAt: 1 }],
  }
  const legacyV3 = { ...legacyV3Payload, checksum: shareBundleChecksum(legacyV3Payload) }
  const migratedV3 = parseShareBundle(JSON.stringify(legacyV3))
  assert.equal(migratedV3.migratedFrom, 3)
  assert.equal(migratedV3.bundle.version, 4)
  assert.equal('comfyWorkflows' in migratedV3.bundle, false)
  assert.equal(migratedV3.bundle.recipes[0].name, 'Cat portrait')

  const bundle = buildShareBundle({ recipes: [recipe], brandKits: [], characterCards: [] })
  const tampered = { ...bundle, recipes: [{ ...recipe, prompt: 'a dog' }] }
  assert.throws(
    () => parseShareBundle(JSON.stringify(tampered)),
    error => error instanceof ShareBundleError && error.code === 'checksum-mismatch',
  )
  const { checksum: _omitted, ...withoutChecksum } = bundle
  assert.throws(
    () => parseShareBundle(JSON.stringify(withoutChecksum)),
    error => error instanceof ShareBundleError && error.code === 'checksum-missing',
  )
  assert.throws(() => parseShareBundle(JSON.stringify({ ...bundle, version: 5 })), error => error instanceof ShareBundleError && error.code === 'invalid-bundle')
  assert.throws(() => parseShareBundle('not json'), error => error instanceof ShareBundleError && error.code === 'invalid-json')
  assert.throws(() => parseShareBundle(JSON.stringify({ schema: 'other', version: 1 })), error => error instanceof ShareBundleError && error.code === 'invalid-bundle')
  assert.throws(() => parseShareBundle('x', 0), error => error instanceof ShareBundleError && error.code === 'too-large')
  assert.throws(() => shareBundleToJson(bundle, 10), error => error instanceof ShareBundleError && error.code === 'too-large')
})

test('validates thumbnails and drops invalid or oversized ones', () => {
  const invalid = buildShareBundle({ recipes: [recipe], brandKits: [], characterCards: [], thumbnail: 'https://example.test/thumb.png' })
  assert.equal('thumbnail' in invalid, false)
  const oversized = buildShareBundle({
    recipes: [recipe],
    brandKits: [],
    characterCards: [],
    thumbnail: `data:image/png;base64,${'A'.repeat(SHARE_BUNDLE_LIMITS.thumbnailChars + 1)}`,
  })
  assert.equal('thumbnail' in oversized, false)
  const first = buildShareBundle({ recipes: [recipe], brandKits: [], characterCards: [] }, 100)
  const second = buildShareBundle({ recipes: [recipe], brandKits: [], characterCards: [], thumbnail }, 100)
  assert.notEqual(first.checksum, second.checksum)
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

test('planRecipeImport applies overwrite, skip and duplicate conflict strategies', () => {
  const existing = [{ ...recipe, createdAt: 1, updatedAt: 1 }]
  const incoming = [{ ...recipe, name: 'Renamed', updatedAt: 5 }]

  const overwrite = planRecipeImport(existing, incoming, 10, 'overwrite')
  assert.equal(overwrite.conflicts, 1)
  assert.equal(overwrite.updates.length, 1)
  assert.equal(overwrite.creates.length, 0)
  assert.equal(overwrite.updates[0].name, 'Renamed')

  const skip = planRecipeImport(existing, incoming, 10, 'skip')
  assert.equal(skip.conflicts, 1)
  assert.equal(skip.updates.length, 0)
  assert.equal(skip.creates.length, 0)
  assert.equal(skip.skippedConflicts, 1)

  const duplicate = planRecipeImport(existing, incoming, 10, 'duplicate')
  assert.equal(duplicate.conflicts, 1)
  assert.equal(duplicate.updates.length, 0)
  assert.equal(duplicate.creates.length, 1)
  assert.equal('id' in duplicate.creates[0], false)
  assert.equal(duplicate.creates[0].name, 'Renamed')

  const sameContent = planRecipeImport(existing, [recipe], 10, 'duplicate')
  assert.equal(sameContent.duplicates, 1)
  assert.equal(sameContent.creates.length, 0)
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

test('planBrandKitImport handles conflict strategies and the kit cap', () => {
  const incoming = [{ ...kit, name: 'Studio 2', updatedAt: 30 }]

  const overwrite = planBrandKitImport([kit], incoming, 'overwrite')
  assert.equal(overwrite.conflicts, 1)
  assert.equal(overwrite.updates, 1)
  assert.equal(overwrite.merged.length, 1)
  assert.equal(overwrite.merged[0].name, 'Studio 2')

  const skip = planBrandKitImport([kit], incoming, 'skip')
  assert.equal(skip.conflicts, 1)
  assert.equal(skip.skipped, 1)
  assert.equal(skip.merged.length, 1)
  assert.equal(skip.merged[0].name, 'Studio')

  const duplicate = planBrandKitImport([kit], incoming, 'duplicate', 20, 100)
  assert.equal(duplicate.conflicts, 1)
  assert.equal(duplicate.additions, 1)
  assert.equal(duplicate.merged.length, 2)
  assert.ok(duplicate.merged.some(item => item.id !== 'k1' && item.name === 'Studio 2'))
  const capped = planBrandKitImport([kit], incoming, 'duplicate', 1)
  assert.equal(capped.merged.length, 1)
  assert.equal(capped.overLimit, 1)
})

test('planCharacterCardImport handles conflict strategies and preserves references', () => {
  const incoming = [{ ...card, name: 'Mia 2', updatedAt: 30 }]

  const skip = planCharacterCardImport([card], incoming, 'skip')
  assert.equal(skip.skipped, 1)
  assert.equal(skip.merged.length, 1)
  assert.equal(skip.merged[0].name, 'Mia')

  const duplicate = planCharacterCardImport([card], incoming, 'duplicate', 20, 100)
  assert.equal(duplicate.additions, 1)
  assert.equal(duplicate.merged.length, 2)
  const copy = duplicate.merged.find(item => item.id !== 'c1')
  assert.ok(copy)
  assert.equal(copy.name, 'Mia 2')
  assert.equal(copy.references[0].dataUrl, dataUrl)

  const overwrite = planCharacterCardImport([card], incoming, 'overwrite')
  assert.equal(overwrite.merged[0].name, 'Mia 2')
  assert.equal(overwrite.updates, 1)
})

test('planShareBundleImport combines all sections under one strategy', () => {
  const bundle = buildShareBundle({
    recipes: [{ ...recipe, name: 'Cat 2' }],
    brandKits: [{ ...kit, name: 'Studio 2' }],
    characterCards: [{ ...card, name: 'Mia 2' }],
  })
  const plan = planShareBundleImport({ recipes: [recipe], brandKits: [kit], characterCards: [card] }, bundle, 'overwrite')
  assert.equal(plan.strategy, 'overwrite')
  assert.equal(plan.recipes.conflicts, 1)
  assert.equal(plan.recipes.updates.length, 1)
  assert.equal(plan.brandKits.updates, 1)
  assert.equal(plan.characterCards.updates, 1)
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

test('parseShareBundleUrl accepts http(s) URLs and rejects unsafe forms', () => {
  assert.equal(parseShareBundleUrl(' https://example.test/bundle.json '), 'https://example.test/bundle.json')
  assert.equal(parseShareBundleUrl('http://127.0.0.1:8080/b.json'), 'http://127.0.0.1:8080/b.json')
  assert.throws(() => parseShareBundleUrl(''), error => error instanceof ShareBundleError && error.code === 'url-invalid')
  assert.throws(() => parseShareBundleUrl('file:///etc/passwd'), error => error instanceof ShareBundleError && error.code === 'url-invalid')
  assert.throws(() => parseShareBundleUrl('https://user:secret@example.test/b.json'), error => error instanceof ShareBundleError && error.code === 'url-invalid')
})

test('fetchShareBundleFromUrl reads with limits and reports failures', async () => {
  const ok = await fetchShareBundleFromUrl('https://example.test/b.json', {
    fetch: async (url, init) => {
      assert.equal(url, 'https://example.test/b.json')
      assert.equal(init.method, 'GET')
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => '{"schema":"x"}' }
    },
  })
  assert.equal(ok, '{"schema":"x"}')

  await assert.rejects(
    () => fetchShareBundleFromUrl('https://example.test/b.json', {
      fetch: async () => ({ ok: false, status: 404, headers: { get: () => null }, text: async () => '' }),
    }),
    error => error instanceof ShareBundleError && error.code === 'url-http',
  )

  await assert.rejects(
    () => fetchShareBundleFromUrl('https://example.test/b.json', {
      maxChars: 4,
      fetch: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => '12345' }),
    }),
    error => error instanceof ShareBundleError && error.code === 'too-large',
  )

  await assert.rejects(
    () => fetchShareBundleFromUrl('https://example.test/b.json', {
      timeoutMs: 5,
      fetch: (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')))
      }),
    }),
    error => error instanceof ShareBundleError && error.code === 'url-timeout',
  )
})

test('URL fetch cap constant is smaller than the local file cap', () => {
  assert.ok(SHARE_BUNDLE_URL_MAX_CHARS < SHARE_BUNDLE_MAX_CHARS)
})
