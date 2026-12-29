import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SHARE_TEMPLATE_CATEGORIES,
  SHARE_TEMPLATE_PACKS,
  filterShareTemplatePacks,
  isSupportedTemplateRecipe,
  templatePackSummary,
} from '../src/client/share-template-market.ts'
import { parseShareBundle, planShareBundleImport, shareBundleToJson } from '../src/client/share-bundle.ts'

const allExistingEmpty = { recipes: [], brandKits: [], characterCards: [] }

test('catalog packs are unique, valid share bundles with checksums', () => {
  assert.ok(SHARE_TEMPLATE_PACKS.length >= 5)
  const ids = new Set()
  for (const pack of SHARE_TEMPLATE_PACKS) {
    assert.equal(ids.has(pack.id), false, `duplicate pack id ${pack.id}`)
    ids.add(pack.id)
    assert.ok(SHARE_TEMPLATE_CATEGORIES.includes(pack.category))
    const summary = templatePackSummary(pack)
    assert.ok(summary.recipes >= 2, `${pack.id} needs starter recipes`)
    assert.ok(pack.bundle.recipes.some(recipe => recipe.name === pack.primaryRecipeName), `${pack.id} primary recipe missing`)
    for (const recipe of pack.bundle.recipes) {
      assert.ok(isSupportedTemplateRecipe({ ...recipe, id: 'x', version: 1, mode: 'text', model: '', channelId: '', n: 1, detail: '', references: [], createdAt: 1, updatedAt: 1 }), `${recipe.name} uses unsupported options`)
      assert.equal(recipe.references.length, 0)
      assert.ok(recipe.prompt.length > 40)
    }
    const parsed = parseShareBundle(shareBundleToJson(pack.bundle))
    assert.deepEqual(parsed.skipped, { recipes: 0, brandKits: 0, characterCards: 0 })
    assert.equal(parsed.migratedFrom, undefined)
    assert.equal(parsed.bundle.checksum, pack.bundle.checksum)
  }
})

test('applying a pack to an empty profile plans all resources', () => {
  const pack = SHARE_TEMPLATE_PACKS[0]
  const plan = planShareBundleImport(allExistingEmpty, pack.bundle, 'skip')
  assert.equal(plan.recipes.creates.length, pack.bundle.recipes.length)
  assert.equal(plan.recipes.updates.length, 0)
  assert.equal(plan.brandKits.additions, pack.bundle.brandKits.length)
  assert.equal(plan.characterCards.additions, pack.bundle.characterCards.length)
  assert.equal(plan.recipes.overLimit, 0)
  // New recipes must not carry the market's stable id; the host assigns one.
  assert.ok(plan.recipes.creates.every(recipe => recipe.id === undefined))
})

test('re-applying the same pack skips existing ids instead of duplicating resources', () => {
  const pack = SHARE_TEMPLATE_PACKS[0]
  const existing = {
    recipes: pack.bundle.recipes.map(recipe => ({ ...recipe, id: recipe.id ?? 'missing' })),
    brandKits: pack.bundle.brandKits.map(kit => ({ ...kit })),
    characterCards: pack.bundle.characterCards.map(card => ({ ...card })),
  }
  const plan = planShareBundleImport(existing, pack.bundle, 'skip')
  assert.equal(plan.recipes.creates.length, 0)
  assert.equal(plan.recipes.duplicates, pack.bundle.recipes.length)
  assert.equal(plan.brandKits.additions, 0)
  assert.equal(plan.brandKits.skipped, pack.bundle.brandKits.length)
  assert.equal(plan.characterCards.additions, 0)
})

test('catalog filter matches category, translated title and resource names', () => {
  const localize = (key) => key.endsWith('.title') ? key.replace('shareMarket.pack.', '') : key
  assert.equal(filterShareTemplatePacks(SHARE_TEMPLATE_PACKS, '', 'all').length, SHARE_TEMPLATE_PACKS.length)
  assert.deepEqual(filterShareTemplatePacks(SHARE_TEMPLATE_PACKS, '', 'ecommerce').map(pack => pack.id), ['market-ecommerce-studio'])
  assert.deepEqual(filterShareTemplatePacks(SHARE_TEMPLATE_PACKS, 'Launch Key Visual', 'all').map(pack => pack.id), ['market-brand-launch'])
  assert.deepEqual(filterShareTemplatePacks(SHARE_TEMPLATE_PACKS, 'ecommerce.title', 'all', localize).map(pack => pack.id), ['market-ecommerce-studio'])
  assert.equal(filterShareTemplatePacks(SHARE_TEMPLATE_PACKS, 'does-not-exist', 'all').length, 0)
})
