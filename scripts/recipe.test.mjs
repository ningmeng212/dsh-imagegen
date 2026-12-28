import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  normalizeRecipe,
  parseRecipeFile,
  readStoredRecipe,
  RecipeValidationError,
  toRecipeFile,
  RECIPE_REFERENCE_LIMIT,
  RECIPE_SCHEMA,
  RECIPE_VERSION,
} from '../src/recipe.ts'
import { listRecipes, removeRecipe, saveRecipe } from '../src/recipe-store.ts'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const reference = (name = 'ref.png') => ({ name, mime: 'image/png', dataUrl: `data:image/png;base64,${PNG}` })

test('recipes normalize studio settings and legacy values', () => {
  const recipe = normalizeRecipe({
    prompt: '  a cat  ',
    size: '1024x1024',
    quality: 'high',
    n: 99,
    detail: 'unknown',
    mode: 'other',
    name: '  ',
  })
  assert.equal(recipe.prompt, 'a cat')
  assert.equal(recipe.name, '未命名配方')
  assert.equal(recipe.mode, 'text')
  assert.equal(recipe.size, '1:1')
  assert.equal(recipe.quality, '4k')
  assert.equal(recipe.n, 4)
  assert.equal(recipe.detail, '')
  assert.deepEqual(recipe.references, [])
  assert.equal(recipe.version, RECIPE_VERSION)
})

test('recipes keep valid edit mode and references', () => {
  const recipe = normalizeRecipe({ prompt: 'edit', mode: 'edit', model: 'm', channelId: 'c', references: [reference()] })
  assert.equal(recipe.mode, 'edit')
  assert.equal(recipe.model, 'm')
  assert.equal(recipe.channelId, 'c')
  assert.equal(recipe.references.length, 1)
  assert.match(recipe.references[0].dataUrl, /^data:image\/png;base64,/)
})

test('recipes reject empty prompts, bad references and unsupported versions', () => {
  assert.throws(() => normalizeRecipe({ prompt: '   ' }), error => error instanceof RecipeValidationError && error.code === 'recipe-prompt-required')
  assert.throws(
    () => normalizeRecipe({ prompt: 'x', references: Array.from({ length: RECIPE_REFERENCE_LIMIT + 1 }, () => reference()) }),
    error => error instanceof RecipeValidationError && error.code === 'recipe-reference-limit',
  )
  assert.throws(
    () => normalizeRecipe({ prompt: 'x', references: [{ name: 'x.svg', mime: 'image/svg+xml', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }] }),
    error => error instanceof RecipeValidationError && error.code === 'recipe-reference-invalid',
  )
  assert.throws(
    () => normalizeRecipe({ schema: RECIPE_SCHEMA, version: 2, prompt: 'x' }),
    error => error instanceof RecipeValidationError && error.code === 'recipe-version-unsupported',
  )
})

test('recipe files round-trip through JSON', () => {
  const saved = normalizeRecipe({ prompt: 'hello', name: 'Cat', mode: 'edit', size: '16:9', quality: '2k', qualityTier: 'xhigh', n: 2, detail: 'high', references: [reference('cat.png')] })
  const stored = { ...saved, id: 'r1', createdAt: 10, updatedAt: 20 }
  const file = toRecipeFile(stored)
  assert.equal(file.schema, RECIPE_SCHEMA)
  assert.equal(file.version, RECIPE_VERSION)
  assert.equal(file.name, 'Cat')
  assert.equal(file.qualityTier, 'xhigh')
  const parsed = parseRecipeFile(JSON.stringify(file))
  assert.equal(parsed.qualityTier, 'xhigh')
  assert.deepEqual(parsed, { ...saved })
  assert.throws(() => parseRecipeFile('not json'), error => error instanceof RecipeValidationError && error.code === 'recipe-json-invalid')
})

test('readStoredRecipe tolerates dropped references but skips invalid rows', () => {
  const stored = readStoredRecipe({ id: 'r1', prompt: 'x', references: [reference(), { dataUrl: 'bad' }], createdAt: 5 })
  assert.equal(stored?.references.length, 1)
  assert.equal(readStoredRecipe({ id: '', prompt: 'x' }), undefined)
  assert.equal(readStoredRecipe({ id: 'r2', prompt: ' ' }), undefined)
})

test('recipe store saves, updates, lists and removes recipes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-recipes-'))
  try {
    const first = await saveRecipe({ version: 1, name: 'One', prompt: 'first', mode: 'text', model: '', channelId: '', size: 'auto', quality: 'auto', n: 1, detail: '', references: [] }, root, 1000)
    assert.equal(first.recipes.length, 1)
    assert.equal(first.recipe.name, 'One')
    assert.equal(first.recipe.createdAt, 1000)
    const second = await saveRecipe({ version: 1, name: 'Two', prompt: 'second', mode: 'text', model: '', channelId: '', size: 'auto', quality: 'auto', n: 1, detail: '', references: [] }, root, 2000)
    assert.deepEqual(second.recipes.map(recipe => recipe.name), ['Two', 'One'])
    const updated = await saveRecipe({ ...first.recipe, prompt: 'updated' }, root, 3000)
    assert.equal(updated.recipe.id, first.recipe.id)
    assert.equal(updated.recipe.createdAt, 1000)
    assert.equal(updated.recipe.updatedAt, 3000)
    assert.equal(updated.recipes.find(recipe => recipe.id === first.recipe.id)?.prompt, 'updated')
    const removed = await removeRecipe(first.recipe.id, root)
    assert.deepEqual(removed.map(recipe => recipe.name), ['Two'])
    assert.deepEqual((await listRecipes(root)).map(recipe => recipe.name), ['Two'])
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('recipe store treats a corrupt index as empty', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-recipes-corrupt-'))
  try {
    await fs.writeFile(path.join(root, 'recipes.json'), '{broken', 'utf8')
    assert.deepEqual(await listRecipes(root), [])
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
