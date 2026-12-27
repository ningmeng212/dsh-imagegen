/**
 * Host-persisted image-generation recipes (prompt + settings + optional
 * reference images). Framework-free so tests and routes can drive it directly.
 */

import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import { normalizeRecipe, readStoredRecipe, RecipeValidationError } from './recipe.ts'
import type { ImageRecipe, ImageRecipeInput } from './protocol.ts'

/** How many saved recipes are retained. */
export const RECIPE_LIMIT = 100

export interface RecipeSaveResult {
  recipe: ImageRecipe
  recipes: ImageRecipe[]
}

function indexFile(root: string): string { return path.join(root, 'recipes.json') }

let pendingMutation: Promise<unknown> = Promise.resolve()
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingMutation.then(operation, operation)
  pendingMutation = next.then(() => undefined, () => undefined)
  return next
}

async function readRecipes(root: string): Promise<ImageRecipe[]> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(indexFile(root), 'utf8'))
    if (!Array.isArray(parsed)) return []
    return parsed.map(readStoredRecipe).filter((recipe): recipe is ImageRecipe => recipe !== undefined)
  } catch {
    return []
  }
}

async function writeRecipes(root: string, recipes: ImageRecipe[]): Promise<void> {
  await fs.mkdir(root, { recursive: true })
  const target = indexFile(root)
  const temp = `${target}.${randomUUID()}.tmp`
  await fs.writeFile(temp, JSON.stringify(recipes, null, 2), 'utf8')
  await fs.rename(temp, target)
}

/** List saved recipes, most recently updated first. */
export async function listRecipes(root = imageDataRoot()): Promise<ImageRecipe[]> {
  const recipes = await readRecipes(root)
  return recipes.sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Create or update one recipe; ids are host-owned but an existing id may be supplied. */
export async function saveRecipe(input: ImageRecipeInput, root = imageDataRoot(), now = Date.now()): Promise<RecipeSaveResult> {
  const normalized = normalizeRecipe(input)
  return await mutate(async () => {
    const recipes = await readRecipes(root)
    const existing = normalized.id === undefined ? undefined : recipes.find(recipe => recipe.id === normalized.id)
    const id = existing?.id ?? randomUUID()
    const recipe: ImageRecipe = {
      ...normalized,
      id,
      references: normalized.references,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    const next = [recipe, ...recipes.filter(item => item.id !== id)]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, RECIPE_LIMIT)
    await writeRecipes(root, next)
    return { recipe, recipes: next }
  })
}

/** Delete one recipe by id. */
export async function removeRecipe(id: string, root = imageDataRoot()): Promise<ImageRecipe[]> {
  const target = id.trim()
  if (target === '') throw new RecipeValidationError('recipe-invalid', 'recipe id is required')
  return await mutate(async () => {
    const recipes = await readRecipes(root)
    const next = recipes.filter(recipe => recipe.id !== target)
    if (next.length !== recipes.length) await writeRecipes(root, next)
    return next.sort((a, b) => b.updatedAt - a.updatedAt)
  })
}
