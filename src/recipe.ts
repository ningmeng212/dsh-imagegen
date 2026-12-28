/**
 * Generation recipes: a saved, shareable bundle of prompt + studio settings
 * (+ optional reference images). Pure validation so both the host store and
 * the browser importer agree on what a valid recipe is.
 */

import { normalizeCount, normalizeDetail, normalizeQuality, normalizeSize } from './client/generation-settings.ts'
import { normalizeNativeQualityTier } from './model-catalog.ts'
import type { GenerateMode, ImageRecipe, ImageRecipeFile, ImageRecipeInput, RecipeReference } from './protocol.ts'

export const RECIPE_SCHEMA = 'dsh-imagegen-recipe' as const
export const RECIPE_VERSION = 1 as const
export const RECIPE_NAME_MAX = 80
export const RECIPE_PROMPT_MAX = 20000
export const RECIPE_REFERENCE_LIMIT = 4
export const RECIPE_REFERENCE_MAX_BYTES = 8 * 1024 * 1024
export const RECIPE_REFERENCE_TOTAL_BYTES = 12 * 1024 * 1024

const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i

/** Validation failure carrying a stable code the route/UI can translate. */
export class RecipeValidationError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'RecipeValidationError'
    this.code = code
  }
}

function base64Bytes(value: string): number {
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor(value.length * 3 / 4) - padding)
}

function normalizeReference(value: unknown): RecipeReference {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RecipeValidationError('recipe-reference-invalid', 'recipe reference must be an object')
  }
  const row = value as Record<string, unknown>
  const dataUrl = typeof row.dataUrl === 'string' ? row.dataUrl.trim() : ''
  const match = DATA_URL.exec(dataUrl)
  if (match === null) {
    throw new RecipeValidationError('recipe-reference-invalid', 'recipe reference must be a PNG/JPEG/WebP/GIF data URL')
  }
  const mime = match[1].toLowerCase()
  const bytes = base64Bytes(match[2] ?? '')
  if (bytes > RECIPE_REFERENCE_MAX_BYTES) {
    throw new RecipeValidationError('recipe-reference-too-large', `recipe reference exceeds ${RECIPE_REFERENCE_MAX_BYTES} bytes`)
  }
  const rawName = typeof row.name === 'string' ? row.name.trim() : ''
  return {
    name: (rawName === '' ? 'reference' : rawName).slice(0, 120),
    mime,
    dataUrl: `data:${mime};base64,${match[2]}`,
  }
}

function unwrapFile(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RecipeValidationError('recipe-invalid', 'recipe must be an object')
  }
  const row = value as Record<string, unknown>
  if (row.schema !== undefined) {
    if (row.schema !== RECIPE_SCHEMA || row.version !== RECIPE_VERSION) {
      throw new RecipeValidationError('recipe-version-unsupported', 'unsupported recipe file version')
    }
    return row
  }
  return row
}

/** Validate and normalize a recipe from the store, a file, or the current studio state. */
export function normalizeRecipe(value: unknown): ImageRecipeInput {
  const row = unwrapFile(value)
  const prompt = typeof row.prompt === 'string' ? row.prompt.trim() : ''
  if (prompt === '') throw new RecipeValidationError('recipe-prompt-required', 'recipe prompt is required')
  if (prompt.length > RECIPE_PROMPT_MAX) throw new RecipeValidationError('recipe-prompt-too-long', `recipe prompt exceeds ${RECIPE_PROMPT_MAX} characters`)
  const rawName = typeof row.name === 'string' ? row.name.trim() : ''
  const name = (rawName === '' ? '未命名配方' : rawName).slice(0, RECIPE_NAME_MAX)
  const mode: GenerateMode = row.mode === 'edit' ? 'edit' : 'text'
  const model = (typeof row.model === 'string' ? row.model.trim() : '').slice(0, 200)
  const channelId = (typeof row.channelId === 'string' ? row.channelId.trim() : '').slice(0, 100)
  const rawRefs = Array.isArray(row.references) ? row.references : []
  if (rawRefs.length > RECIPE_REFERENCE_LIMIT) {
    throw new RecipeValidationError('recipe-reference-limit', `a recipe accepts at most ${RECIPE_REFERENCE_LIMIT} reference images`)
  }
  const references = rawRefs.map(normalizeReference)
  const totalBytes = references.reduce((sum, ref) => {
    const match = DATA_URL.exec(ref.dataUrl)
    return sum + base64Bytes(match?.[2] ?? '')
  }, 0)
  if (totalBytes > RECIPE_REFERENCE_TOTAL_BYTES) {
    throw new RecipeValidationError('recipe-reference-total-too-large', `recipe references exceed ${RECIPE_REFERENCE_TOTAL_BYTES} bytes in total`)
  }
  const qualityTier = typeof row.qualityTier === 'string' && row.qualityTier.trim() !== ''
    ? normalizeNativeQualityTier(row.qualityTier)
    : undefined
  return {
    ...(typeof row.id === 'string' && row.id.trim() !== '' ? { id: row.id.trim() } : {}),
    version: RECIPE_VERSION,
    name,
    prompt,
    mode,
    model,
    channelId,
    size: normalizeSize(typeof row.size === 'string' ? row.size : ''),
    quality: normalizeQuality(typeof row.quality === 'string' ? row.quality : ''),
    ...(qualityTier === undefined ? {} : { qualityTier }),
    n: normalizeCount(row.n),
    detail: normalizeDetail(typeof row.detail === 'string' ? row.detail : ''),
    references,
  }
}

/** Wrap a stored recipe as the JSON file handed to the user (export button). */
export function toRecipeFile(recipe: ImageRecipe): ImageRecipeFile {
  return {
    schema: RECIPE_SCHEMA,
    version: RECIPE_VERSION,
    name: recipe.name,
    prompt: recipe.prompt,
    mode: recipe.mode,
    model: recipe.model,
    channelId: recipe.channelId,
    size: recipe.size,
    quality: recipe.quality,
    ...(recipe.qualityTier === undefined ? {} : { qualityTier: recipe.qualityTier }),
    n: recipe.n,
    detail: recipe.detail,
    references: recipe.references,
  }
}

/** Validate a file before sending it to the host (keeps bad files local). */
export function parseRecipeFile(text: string): ImageRecipeInput {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new RecipeValidationError('recipe-json-invalid', 'recipe file is not valid JSON')
  }
  return normalizeRecipe(parsed)
}

function storedReference(value: unknown): RecipeReference | undefined {
  try {
    return normalizeReference(value)
  } catch {
    return undefined
  }
}

/** Rehydrate a persisted recipe, dropping corrupt fields instead of failing the list. */
export function readStoredRecipe(value: unknown): ImageRecipe | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'string' || row.id.trim() === '') return undefined
  if (typeof row.prompt !== 'string' || row.prompt.trim() === '') return undefined
  const references = (Array.isArray(row.references) ? row.references : [])
    .slice(0, RECIPE_REFERENCE_LIMIT)
    .map(storedReference)
    .filter((ref): ref is RecipeReference => ref !== undefined)
  let normalized: ImageRecipeInput
  try {
    normalized = normalizeRecipe({ ...row, references: [] })
  } catch {
    return undefined
  }
  const createdAt = typeof row.createdAt === 'number' && Number.isFinite(row.createdAt) ? row.createdAt : Date.now()
  const updatedAt = typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? row.updatedAt : createdAt
  return {
    ...normalized,
    id: row.id.trim(),
    references,
    createdAt,
    updatedAt,
  }
}
