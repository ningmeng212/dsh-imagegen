/**
 * Browser-side share bundles: one JSON file carrying saved recipes, brand kits
 * and character cards. Recipes keep their reference images as data URLs; the
 * bundle is deliberately uncompressed so the import path needs no new runtime
 * dependency. Host-owned recipe ids are only honored when the recipe maps to
 * an existing record; new recipes let the host assign a fresh id.
 */
import { normalizeRecipe } from '../recipe.ts'
import type { ImageRecipe, ImageRecipeInput } from '../protocol.ts'
import { normalizeBrandKit, type BrandKit } from './brand-kit.ts'
import { CHARACTER_CARD_LIMITS, normalizeCharacterCard, type CharacterCard } from './character-card.ts'

export const SHARE_BUNDLE_SCHEMA = 'dsh-imagegen-share-bundle' as const
export const SHARE_BUNDLE_VERSION = 1 as const
export const SHARE_BUNDLE_MAX_CHARS = 32_000_000
export const SHARE_BUNDLE_LIMITS = {
  recipes: 100,
  brandKits: 20,
  characterCards: CHARACTER_CARD_LIMITS.cards,
} as const

/** A recipe inside a bundle. Timestamps are informational; the host owns ids. */
export type ShareBundleRecipe = ImageRecipeInput & { createdAt?: number; updatedAt?: number }

export interface ShareBundle {
  schema: typeof SHARE_BUNDLE_SCHEMA
  version: typeof SHARE_BUNDLE_VERSION
  exportedAt: number
  pluginVersion?: string
  recipes: ShareBundleRecipe[]
  brandKits: BrandKit[]
  characterCards: CharacterCard[]
}

export interface ShareBundleInput {
  recipes: ImageRecipe[]
  brandKits: BrandKit[]
  characterCards: CharacterCard[]
  exportedAt?: number
  pluginVersion?: string
}

export interface ShareBundleSkipped {
  recipes: number
  brandKits: number
  characterCards: number
}

export interface ShareBundleParseResult {
  bundle: ShareBundle
  skipped: ShareBundleSkipped
}

export interface ShareBundleRecipePlan {
  updates: ImageRecipeInput[]
  creates: ImageRecipeInput[]
  duplicates: number
  invalid: number
  overLimit: number
}

export class ShareBundleError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ShareBundleError'
    this.code = code
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function limitWithCounts<T>(value: unknown, limit: number): { items: unknown[]; extra: number } {
  if (!Array.isArray(value)) return { items: [], extra: 0 }
  return { items: value.slice(0, limit), extra: Math.max(0, value.length - limit) }
}

/** Build a share bundle from valid local resources. Invalid entries are dropped. */
export function buildShareBundle(input: ShareBundleInput, now = Date.now()): ShareBundle {
  const recipes: ShareBundleRecipe[] = []
  for (const raw of input.recipes.slice(0, SHARE_BUNDLE_LIMITS.recipes)) {
    try {
      const normalized = normalizeRecipe(raw)
      const createdAt = finiteNumber(raw.createdAt)
      const updatedAt = finiteNumber(raw.updatedAt)
      recipes.push({
        ...normalized,
        ...(createdAt === undefined ? {} : { createdAt }),
        ...(updatedAt === undefined ? {} : { updatedAt }),
      })
    } catch {
      // A corrupt local recipe must not block exporting the rest.
    }
  }
  const brandKits: BrandKit[] = []
  for (const raw of input.brandKits.slice(0, SHARE_BUNDLE_LIMITS.brandKits)) {
    const kit = normalizeBrandKit(raw, now)
    if (kit !== undefined) brandKits.push(kit)
  }
  const characterCards: CharacterCard[] = []
  for (const raw of input.characterCards.slice(0, SHARE_BUNDLE_LIMITS.characterCards)) {
    const card = normalizeCharacterCard(raw, now)
    if (card !== undefined) characterCards.push(card)
  }
  return {
    schema: SHARE_BUNDLE_SCHEMA,
    version: SHARE_BUNDLE_VERSION,
    exportedAt: finiteNumber(input.exportedAt) ?? now,
    ...(input.pluginVersion === undefined || input.pluginVersion.trim() === '' ? {} : { pluginVersion: input.pluginVersion.trim() }),
    recipes,
    brandKits,
    characterCards,
  }
}

/** Serialize and enforce the bundle-size cap before a download is offered. */
export function shareBundleToJson(bundle: ShareBundle, maxChars = SHARE_BUNDLE_MAX_CHARS): string {
  const text = JSON.stringify(bundle, null, 2)
  if (text.length > maxChars) {
    throw new ShareBundleError('too-large', `share bundle exceeds ${maxChars} characters`)
  }
  return text
}

/** Parse one bundle file, skipping invalid entries and counting every skip. */
export function parseShareBundle(input: string, maxChars = SHARE_BUNDLE_MAX_CHARS, now = Date.now()): ShareBundleParseResult {
  if (input.length > maxChars) throw new ShareBundleError('too-large', `share bundle exceeds ${maxChars} characters`)
  let parsed: unknown
  try {
    parsed = JSON.parse(input) as unknown
  } catch {
    throw new ShareBundleError('invalid-json', 'share bundle is not valid JSON')
  }
  if (!isRecord(parsed) || parsed.schema !== SHARE_BUNDLE_SCHEMA || parsed.version !== SHARE_BUNDLE_VERSION) {
    throw new ShareBundleError('invalid-bundle', 'unsupported share bundle format')
  }
  const rawRecipes = parsed.recipes === undefined ? [] : parsed.recipes
  const rawBrandKits = parsed.brandKits === undefined ? [] : parsed.brandKits
  const rawCharacterCards = parsed.characterCards === undefined ? [] : parsed.characterCards
  if (!Array.isArray(rawRecipes) || !Array.isArray(rawBrandKits) || !Array.isArray(rawCharacterCards)) {
    throw new ShareBundleError('invalid-bundle', 'share bundle sections must be arrays')
  }
  const skipped: ShareBundleSkipped = { recipes: 0, brandKits: 0, characterCards: 0 }
  const recipeSelection = limitWithCounts(rawRecipes, SHARE_BUNDLE_LIMITS.recipes)
  skipped.recipes += recipeSelection.extra
  const recipes: ShareBundleRecipe[] = []
  for (const raw of recipeSelection.items) {
    try {
      const normalized = normalizeRecipe(raw)
      if (isRecord(raw)) {
        const createdAt = finiteNumber(raw.createdAt)
        const updatedAt = finiteNumber(raw.updatedAt)
        recipes.push({
          ...normalized,
          ...(createdAt === undefined ? {} : { createdAt }),
          ...(updatedAt === undefined ? {} : { updatedAt }),
        })
      } else {
        recipes.push(normalized)
      }
    } catch {
      skipped.recipes += 1
    }
  }
  const kitSelection = limitWithCounts(rawBrandKits, SHARE_BUNDLE_LIMITS.brandKits)
  skipped.brandKits += kitSelection.extra
  const brandKits: BrandKit[] = []
  for (const raw of kitSelection.items) {
    const kit = normalizeBrandKit(raw, now)
    if (kit === undefined) skipped.brandKits += 1
    else brandKits.push(kit)
  }
  const cardSelection = limitWithCounts(rawCharacterCards, SHARE_BUNDLE_LIMITS.characterCards)
  skipped.characterCards += cardSelection.extra
  const characterCards: CharacterCard[] = []
  for (const raw of cardSelection.items) {
    const card = normalizeCharacterCard(raw, now)
    if (card === undefined) skipped.characterCards += 1
    else characterCards.push(card)
  }
  return {
    bundle: {
      schema: SHARE_BUNDLE_SCHEMA,
      version: SHARE_BUNDLE_VERSION,
      exportedAt: finiteNumber(parsed.exportedAt) ?? now,
      ...(typeof parsed.pluginVersion === 'string' && parsed.pluginVersion.trim() !== ''
        ? { pluginVersion: parsed.pluginVersion.trim().slice(0, 40) }
        : {}),
      recipes,
      brandKits,
      characterCards,
    },
    skipped,
  }
}

/** Content signature used to avoid creating the same recipe twice across hosts. */
export function recipeSignature(recipe: ImageRecipeInput): string {
  const references = recipe.references
    .map(reference => [reference.name, reference.mime, reference.dataUrl].join('\u0000'))
    .join('\u0001')
  return JSON.stringify([
    recipe.name,
    recipe.prompt,
    recipe.mode,
    recipe.model,
    recipe.channelId,
    recipe.size,
    recipe.quality,
    recipe.qualityTier ?? '',
    recipe.n,
    recipe.detail,
    references,
  ])
}

/**
 * Decide how incoming recipes map onto the host's current list. Existing ids
 * become updates; new content becomes creates; identical content is skipped.
 */
export function planRecipeImport(
  existing: ImageRecipe[],
  incoming: ShareBundleRecipe[],
  limit = SHARE_BUNDLE_LIMITS.recipes,
): ShareBundleRecipePlan {
  const updates: ImageRecipeInput[] = []
  const creates: ImageRecipeInput[] = []
  let duplicates = 0
  let invalid = 0
  let overLimit = 0
  const knownIds = new Set(existing.map(recipe => recipe.id))
  const signatureToId = new Map<string, string>()
  const idToSignature = new Map<string, string>()
  for (const recipe of existing) {
    const signature = recipeSignature(recipe)
    signatureToId.set(signature, recipe.id)
    idToSignature.set(recipe.id, signature)
  }
  for (const raw of incoming) {
    let normalized: ImageRecipeInput
    try {
      normalized = normalizeRecipe(raw)
    } catch {
      invalid += 1
      continue
    }
    const signature = recipeSignature(normalized)
    const id = normalized.id
    if (id !== undefined && knownIds.has(id)) {
      updates.push({ ...normalized, id })
      const previousSignature = idToSignature.get(id)
      if (previousSignature !== undefined) signatureToId.delete(previousSignature)
      signatureToId.set(signature, id)
      idToSignature.set(id, signature)
      continue
    }
    if (signatureToId.has(signature)) {
      duplicates += 1
      continue
    }
    if (existing.length + creates.length >= limit) {
      overLimit += 1
      continue
    }
    const input: ImageRecipeInput = { ...normalized }
    delete input.id
    creates.push(input)
    signatureToId.set(signature, '')
  }
  return { updates, creates, duplicates, invalid, overLimit }
}

/** Merge character cards by id, newest update first, bounded by the card cap. */
export function mergeSharedCharacters(existing: CharacterCard[], incoming: CharacterCard[], limit = SHARE_BUNDLE_LIMITS.characterCards): CharacterCard[] {
  const merged = new Map<string, CharacterCard>()
  for (const raw of [...existing, ...incoming]) {
    const card = normalizeCharacterCard(raw)
    if (card !== undefined) merged.set(card.id, card)
  }
  return [...merged.values()]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, limit)
}
