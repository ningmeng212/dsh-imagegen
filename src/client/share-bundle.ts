/**
 * Browser-side share bundles: one JSON file carrying saved recipes, brand kits
 * and character cards. Recipes keep their reference images as data URLs; the
 * bundle is deliberately uncompressed so the import path needs no new runtime
 * dependency. Host-owned recipe ids are only honored when the recipe maps to
 * an existing record; new recipes let the host assign a fresh id.
 *
 * v2 adds a CRC32 integrity checksum, an optional preview thumbnail, version 1
 * migration, explicit conflict strategies and a guarded URL fetch helper. v3
 * adds shared ComfyUI workflow templates. The checksum catches accidental
 * corruption or manual edits; it is not a digital signature and must not be
 * treated as proof that a bundle came from a trusted publisher.
 */
import { normalizeRecipe } from '../recipe.ts'
import type { ImageRecipe, ImageRecipeInput } from '../protocol.ts'
import { normalizeBrandKit, type BrandKit } from './brand-kit.ts'
import { CHARACTER_CARD_LIMITS, normalizeCharacterCard, type CharacterCard } from './character-card.ts'
import { normalizeComfyWorkflowTemplate, type ComfyWorkflowTemplate } from './comfy-workflow-library.ts'
import { COMFYUI_WORKFLOW_LIMITS } from '../comfyui.ts'

export const SHARE_BUNDLE_SCHEMA = 'dsh-imagegen-share-bundle' as const
export const SHARE_BUNDLE_VERSION = 3 as const
export const SHARE_BUNDLE_SUPPORTED_VERSIONS = [1, 2, 3] as const
export const SHARE_BUNDLE_MAX_CHARS = 32_000_000
export const SHARE_BUNDLE_URL_MAX_CHARS = 8_000_000
export const SHARE_BUNDLE_URL_TIMEOUT_MS = 15_000
export const SHARE_BUNDLE_LIMITS = {
  recipes: 100,
  brandKits: 20,
  characterCards: CHARACTER_CARD_LIMITS.cards,
  comfyWorkflows: COMFYUI_WORKFLOW_LIMITS.workflows,
  thumbnailChars: 200_000,
} as const

export type ShareBundleConflictStrategy = 'overwrite' | 'skip' | 'duplicate'
export const SHARE_BUNDLE_CONFLICT_STRATEGIES: readonly ShareBundleConflictStrategy[] = ['overwrite', 'skip', 'duplicate']

/** A recipe inside a bundle. Timestamps are informational; the host owns ids. */
export type ShareBundleRecipe = ImageRecipeInput & { createdAt?: number; updatedAt?: number }

export interface ShareBundle {
  schema: typeof SHARE_BUNDLE_SCHEMA
  version: typeof SHARE_BUNDLE_VERSION
  exportedAt: number
  pluginVersion?: string
  /** Small image data URL rendered in the import preview. Never an external URL. */
  thumbnail?: string
  recipes: ShareBundleRecipe[]
  brandKits: BrandKit[]
  characterCards: CharacterCard[]
  comfyWorkflows: ComfyWorkflowTemplate[]
  /** CRC32 of the normalized bundle payload, excluding this field. */
  checksum: string
}

export type ShareBundlePayload = Omit<ShareBundle, 'checksum'>

export interface ShareBundleInput {
  recipes: ImageRecipe[]
  brandKits: BrandKit[]
  characterCards: CharacterCard[]
  comfyWorkflows?: ComfyWorkflowTemplate[]
  exportedAt?: number
  pluginVersion?: string
  thumbnail?: string
}

export interface ShareBundleSkipped {
  recipes: number
  brandKits: number
  characterCards: number
  comfyWorkflows: number
}

export interface ShareBundleParseResult {
  bundle: ShareBundle
  skipped: ShareBundleSkipped
  /** Set when a v1 bundle was upgraded in memory to the current version. */
  migratedFrom?: 1 | 2
}

export interface ShareBundleRecipePlan {
  updates: ImageRecipeInput[]
  creates: ImageRecipeInput[]
  duplicates: number
  invalid: number
  overLimit: number
  /** Incoming recipes whose id matches a local record. */
  conflicts: number
  /** Conflicts intentionally skipped by the chosen strategy. */
  skippedConflicts: number
}

export interface ShareBundleCollectionPlan<T> {
  merged: T[]
  additions: number
  updates: number
  conflicts: number
  skipped: number
  overLimit: number
}

export interface ShareBundleExisting {
  recipes: ImageRecipe[]
  brandKits: BrandKit[]
  characterCards: CharacterCard[]
  comfyWorkflows: ComfyWorkflowTemplate[]
}

export interface ShareBundleImportPlan {
  strategy: ShareBundleConflictStrategy
  recipes: ShareBundleRecipePlan
  brandKits: ShareBundleCollectionPlan<BrandKit>
  characterCards: ShareBundleCollectionPlan<CharacterCard>
  comfyWorkflows: ShareBundleCollectionPlan<ComfyWorkflowTemplate>
}

export interface ShareBundleFetchResponse {
  ok: boolean
  status: number
  headers: { get(name: string): string | null }
  text(): Promise<string>
}

export type ShareBundleFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal },
) => Promise<ShareBundleFetchResponse>

export interface FetchShareBundleOptions {
  fetch?: ShareBundleFetch
  maxChars?: number
  timeoutMs?: number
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

function normalizeThumbnail(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > SHARE_BUNDLE_LIMITS.thumbnailChars) return undefined
  if (!/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(trimmed)) return undefined
  return trimmed
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let current = index
    for (let bit = 0; bit < 8; bit += 1) {
      current = (current & 1) !== 0 ? 0xedb88320 ^ (current >>> 1) : current >>> 1
    }
    table[index] = current >>> 0
  }
  return table
})()

function utf8Bytes(text: string): number[] {
  const bytes: number[] = []
  for (let index = 0; index < text.length; index += 1) {
    let code = text.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const low = text.charCodeAt(index + 1)
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00)
        index += 1
      }
    }
    if (code < 0x80) bytes.push(code)
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
  }
  return bytes
}

function crc32Hex(text: string): string {
  const bytes = utf8Bytes(text)
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  }
  return `crc32-${((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0')}`
}

/** Stable payload shape shared by export and import so checksums line up. */
function bundlePayload(input: {
  exportedAt: number
  pluginVersion?: string
  thumbnail?: string
  recipes: ShareBundleRecipe[]
  brandKits: BrandKit[]
  characterCards: CharacterCard[]
  comfyWorkflows: ComfyWorkflowTemplate[]
}): ShareBundlePayload {
  const pluginVersion = input.pluginVersion?.trim()
  const thumbnail = normalizeThumbnail(input.thumbnail)
  return {
    schema: SHARE_BUNDLE_SCHEMA,
    version: SHARE_BUNDLE_VERSION,
    exportedAt: input.exportedAt,
    ...(pluginVersion === undefined || pluginVersion === '' ? {} : { pluginVersion: pluginVersion.slice(0, 40) }),
    ...(thumbnail === undefined ? {} : { thumbnail }),
    recipes: input.recipes,
    brandKits: input.brandKits,
    characterCards: input.characterCards,
    comfyWorkflows: input.comfyWorkflows,
  }
}

/** CRC32 over the normalized payload. Detects corruption, not malicious re-signing. */
export function shareBundleChecksum(bundle: ShareBundlePayload): string {
  return crc32Hex(JSON.stringify(bundle))
}

function normalizeRecipes(rawRecipes: unknown, limit: number): { recipes: ShareBundleRecipe[]; skipped: number } {
  const selection = limitWithCounts(rawRecipes, limit)
  let skipped = selection.extra
  const recipes: ShareBundleRecipe[] = []
  for (const raw of selection.items) {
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
      skipped += 1
    }
  }
  return { recipes, skipped }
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
  const comfyWorkflows: ComfyWorkflowTemplate[] = []
  for (const raw of (input.comfyWorkflows ?? []).slice(0, SHARE_BUNDLE_LIMITS.comfyWorkflows)) {
    const template = normalizeComfyWorkflowTemplate(raw, now)
    if (template !== undefined) comfyWorkflows.push(template)
  }
  const payload = bundlePayload({
    exportedAt: finiteNumber(input.exportedAt) ?? now,
    pluginVersion: input.pluginVersion,
    thumbnail: input.thumbnail,
    recipes,
    brandKits,
    characterCards,
    comfyWorkflows,
  })
  return { ...payload, checksum: shareBundleChecksum(payload) }
}

/** Serialize and enforce the bundle-size cap before a download is offered. */
export function shareBundleToJson(bundle: ShareBundle, maxChars = SHARE_BUNDLE_MAX_CHARS): string {
  const text = JSON.stringify(bundle, null, 2)
  if (text.length > maxChars) {
    throw new ShareBundleError('too-large', `share bundle exceeds ${maxChars} characters`)
  }
  return text
}

/** Parse one bundle file, migrating v1, verifying v2 checksums, and counting skips. */
export function parseShareBundle(input: string, maxChars = SHARE_BUNDLE_MAX_CHARS, now = Date.now()): ShareBundleParseResult {
  if (input.length > maxChars) throw new ShareBundleError('too-large', `share bundle exceeds ${maxChars} characters`)
  let parsed: unknown
  try {
    parsed = JSON.parse(input) as unknown
  } catch {
    throw new ShareBundleError('invalid-json', 'share bundle is not valid JSON')
  }
  if (!isRecord(parsed) || parsed.schema !== SHARE_BUNDLE_SCHEMA) {
    throw new ShareBundleError('invalid-bundle', 'unsupported share bundle format')
  }
  const version = parsed.version
  if (version !== 1 && version !== 2 && version !== 3) {
    throw new ShareBundleError('invalid-bundle', 'unsupported share bundle version')
  }
  const rawRecipes = parsed.recipes === undefined ? [] : parsed.recipes
  const rawBrandKits = parsed.brandKits === undefined ? [] : parsed.brandKits
  const rawCharacterCards = parsed.characterCards === undefined ? [] : parsed.characterCards
  const rawComfyWorkflows = version === 3 && parsed.comfyWorkflows !== undefined ? parsed.comfyWorkflows : []
  if (!Array.isArray(rawRecipes) || !Array.isArray(rawBrandKits) || !Array.isArray(rawCharacterCards) || !Array.isArray(rawComfyWorkflows)) {
    throw new ShareBundleError('invalid-bundle', 'share bundle sections must be arrays')
  }
  const recipeResult = normalizeRecipes(rawRecipes, SHARE_BUNDLE_LIMITS.recipes)
  const skipped: ShareBundleSkipped = { recipes: recipeResult.skipped, brandKits: 0, characterCards: 0, comfyWorkflows: 0 }
  const brandKits: BrandKit[] = []
  const kitSelection = limitWithCounts(rawBrandKits, SHARE_BUNDLE_LIMITS.brandKits)
  skipped.brandKits += kitSelection.extra
  for (const raw of kitSelection.items) {
    const kit = normalizeBrandKit(raw, now)
    if (kit === undefined) skipped.brandKits += 1
    else brandKits.push(kit)
  }
  const characterCards: CharacterCard[] = []
  const cardSelection = limitWithCounts(rawCharacterCards, SHARE_BUNDLE_LIMITS.characterCards)
  skipped.characterCards += cardSelection.extra
  for (const raw of cardSelection.items) {
    const card = normalizeCharacterCard(raw, now)
    if (card === undefined) skipped.characterCards += 1
    else characterCards.push(card)
  }
  const comfyWorkflows: ComfyWorkflowTemplate[] = []
  const workflowSelection = limitWithCounts(rawComfyWorkflows, SHARE_BUNDLE_LIMITS.comfyWorkflows)
  skipped.comfyWorkflows += workflowSelection.extra
  for (const raw of workflowSelection.items) {
    const template = normalizeComfyWorkflowTemplate(raw, now)
    if (template === undefined) skipped.comfyWorkflows += 1
    else comfyWorkflows.push(template)
  }
  const payload = bundlePayload({
    exportedAt: finiteNumber(parsed.exportedAt) ?? now,
    pluginVersion: typeof parsed.pluginVersion === 'string' ? parsed.pluginVersion : undefined,
    thumbnail: typeof parsed.thumbnail === 'string' ? parsed.thumbnail : undefined,
    recipes: recipeResult.recipes,
    brandKits,
    characterCards,
    comfyWorkflows,
  })
  if (version === 2) {
    const declared = typeof parsed.checksum === 'string' ? parsed.checksum.trim() : ''
    if (declared === '') throw new ShareBundleError('checksum-missing', 'share bundle checksum is missing')
    const legacyPayload = {
      schema: payload.schema,
      version: 2,
      exportedAt: payload.exportedAt,
      ...(payload.pluginVersion === undefined ? {} : { pluginVersion: payload.pluginVersion }),
      ...(payload.thumbnail === undefined ? {} : { thumbnail: payload.thumbnail }),
      recipes: payload.recipes,
      brandKits: payload.brandKits,
      characterCards: payload.characterCards,
    }
    if (declared !== crc32Hex(JSON.stringify(legacyPayload))) {
      throw new ShareBundleError('checksum-mismatch', 'share bundle checksum does not match its content')
    }
  }
  if (version === 3) {
    const declared = typeof parsed.checksum === 'string' ? parsed.checksum.trim() : ''
    if (declared === '') throw new ShareBundleError('checksum-missing', 'share bundle checksum is missing')
    if (declared !== shareBundleChecksum(payload)) {
      throw new ShareBundleError('checksum-mismatch', 'share bundle checksum does not match its content')
    }
  }
  return {
    bundle: { ...payload, checksum: shareBundleChecksum(payload) },
    skipped,
    ...(version === 1 || version === 2 ? { migratedFrom: version } : {}),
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
 * become updates under `overwrite`, are dropped under `skip`, or become new
 * records under `duplicate`; identical content is always deduplicated.
 */
export function planRecipeImport(
  existing: ImageRecipe[],
  incoming: ShareBundleRecipe[],
  limit = SHARE_BUNDLE_LIMITS.recipes,
  strategy: ShareBundleConflictStrategy = 'overwrite',
): ShareBundleRecipePlan {
  const updates: ImageRecipeInput[] = []
  const creates: ImageRecipeInput[] = []
  let duplicates = 0
  let invalid = 0
  let overLimit = 0
  let conflicts = 0
  let skippedConflicts = 0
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
    const knownId = id !== undefined && knownIds.has(id)
    if (knownId) {
      conflicts += 1
      if (idToSignature.get(id) === signature) {
        duplicates += 1
        continue
      }
      if (strategy === 'overwrite') {
        updates.push({ ...normalized, id })
        const previousSignature = idToSignature.get(id)
        if (previousSignature !== undefined) signatureToId.delete(previousSignature)
        signatureToId.set(signature, id)
        idToSignature.set(id, signature)
        continue
      }
      if (strategy === 'skip') {
        skippedConflicts += 1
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
  return { updates, creates, duplicates, invalid, overLimit, conflicts, skippedConflicts }
}

function freshCopyId(used: Set<string>, prefix: 'brand' | 'character' | 'workflow', now: number): string {
  let counter = 1
  while (true) {
    const id = `${prefix}-${now.toString(36)}-copy-${counter}`
    if (!used.has(id)) return id
    counter += 1
  }
}

/** Plan brand-kit conflicts while preserving the existing cap. */
export function planBrandKitImport(
  existing: BrandKit[],
  incoming: BrandKit[],
  strategy: ShareBundleConflictStrategy = 'overwrite',
  limit = SHARE_BUNDLE_LIMITS.brandKits,
  now = Date.now(),
): ShareBundleCollectionPlan<BrandKit> {
  const map = new Map<string, BrandKit>()
  for (const raw of existing) {
    const kit = normalizeBrandKit(raw, now)
    if (kit !== undefined) map.set(kit.id, kit)
  }
  const used = new Set(map.keys())
  let additions = 0
  let updates = 0
  let conflicts = 0
  let skipped = 0
  let overLimit = 0
  for (const raw of incoming) {
    let kit = normalizeBrandKit(raw, now)
    if (kit === undefined) continue
    if (map.has(kit.id)) {
      conflicts += 1
      if (strategy === 'overwrite') {
        map.set(kit.id, kit)
        updates += 1
        continue
      }
      if (strategy === 'skip') {
        skipped += 1
        continue
      }
      if (map.size >= limit) {
        overLimit += 1
        continue
      }
      kit = { ...kit, id: freshCopyId(used, 'brand', now) }
    }
    if (map.size >= limit) {
      overLimit += 1
      continue
    }
    map.set(kit.id, kit)
    used.add(kit.id)
    additions += 1
  }
  return {
    merged: [...map.values()].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, limit),
    additions,
    updates,
    conflicts,
    skipped,
    overLimit,
  }
}

/** Plan character-card conflicts with the same overwrite/skip/duplicate rules. */
export function planCharacterCardImport(
  existing: CharacterCard[],
  incoming: CharacterCard[],
  strategy: ShareBundleConflictStrategy = 'overwrite',
  limit = SHARE_BUNDLE_LIMITS.characterCards,
  now = Date.now(),
): ShareBundleCollectionPlan<CharacterCard> {
  const map = new Map<string, CharacterCard>()
  for (const raw of existing) {
    const card = normalizeCharacterCard(raw, now)
    if (card !== undefined) map.set(card.id, card)
  }
  const used = new Set(map.keys())
  let additions = 0
  let updates = 0
  let conflicts = 0
  let skipped = 0
  let overLimit = 0
  for (const raw of incoming) {
    let card = normalizeCharacterCard(raw, now)
    if (card === undefined) continue
    if (map.has(card.id)) {
      conflicts += 1
      if (strategy === 'overwrite') {
        map.set(card.id, card)
        updates += 1
        continue
      }
      if (strategy === 'skip') {
        skipped += 1
        continue
      }
      if (map.size >= limit) {
        overLimit += 1
        continue
      }
      card = { ...card, id: freshCopyId(used, 'character', now) }
    }
    if (map.size >= limit) {
      overLimit += 1
      continue
    }
    map.set(card.id, card)
    used.add(card.id)
    additions += 1
  }
  return {
    merged: [...map.values()].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, limit),
    additions,
    updates,
    conflicts,
    skipped,
    overLimit,
  }
}

/** Plan ComfyUI workflow template conflicts with the shared collection rules. */
export function planComfyWorkflowImport(
  existing: ComfyWorkflowTemplate[],
  incoming: ComfyWorkflowTemplate[],
  strategy: ShareBundleConflictStrategy = 'overwrite',
  limit = SHARE_BUNDLE_LIMITS.comfyWorkflows,
  now = Date.now(),
): ShareBundleCollectionPlan<ComfyWorkflowTemplate> {
  const map = new Map<string, ComfyWorkflowTemplate>()
  for (const raw of existing) {
    const template = normalizeComfyWorkflowTemplate(raw, now)
    if (template !== undefined) map.set(template.id, template)
  }
  const used = new Set(map.keys())
  let additions = 0
  let updates = 0
  let conflicts = 0
  let skipped = 0
  let overLimit = 0
  for (const raw of incoming) {
    let template = normalizeComfyWorkflowTemplate(raw, now)
    if (template === undefined) continue
    if (map.has(template.id)) {
      conflicts += 1
      if (strategy === 'overwrite') {
        map.set(template.id, template)
        updates += 1
        continue
      }
      if (strategy === 'skip') {
        skipped += 1
        continue
      }
      if (map.size >= limit) {
        overLimit += 1
        continue
      }
      template = { ...template, id: freshCopyId(used, 'workflow', now) }
    }
    if (map.size >= limit) {
      overLimit += 1
      continue
    }
    map.set(template.id, template)
    used.add(template.id)
    additions += 1
  }
  return {
    merged: [...map.values()].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, limit),
    additions,
    updates,
    conflicts,
    skipped,
    overLimit,
  }
}

/** Combined preview plan for all bundle sections. */
export function planShareBundleImport(
  existing: ShareBundleExisting,
  bundle: ShareBundle,
  strategy: ShareBundleConflictStrategy = 'overwrite',
  now = Date.now(),
): ShareBundleImportPlan {
  return {
    strategy,
    recipes: planRecipeImport(existing.recipes, bundle.recipes, SHARE_BUNDLE_LIMITS.recipes, strategy),
    brandKits: planBrandKitImport(existing.brandKits, bundle.brandKits, strategy, SHARE_BUNDLE_LIMITS.brandKits, now),
    characterCards: planCharacterCardImport(existing.characterCards, bundle.characterCards, strategy, SHARE_BUNDLE_LIMITS.characterCards, now),
    comfyWorkflows: planComfyWorkflowImport(existing.comfyWorkflows ?? [], bundle.comfyWorkflows, strategy, SHARE_BUNDLE_LIMITS.comfyWorkflows, now),
  }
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

/** Validate and normalize a user-supplied bundle URL (http/https only). */
export function parseShareBundleUrl(input: string): string {
  const trimmed = input.trim()
  if (trimmed === '' || trimmed.length > 2048) {
    throw new ShareBundleError('url-invalid', 'share bundle URL is invalid')
  }
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new ShareBundleError('url-invalid', 'share bundle URL is invalid')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ShareBundleError('url-invalid', 'share bundle URL must use http or https')
  }
  if (url.username !== '' || url.password !== '') {
    throw new ShareBundleError('url-invalid', 'share bundle URL must not embed credentials')
  }
  return url.href
}

/** Fetch a bundle text from a URL with a size guard and timeout. */
export async function fetchShareBundleFromUrl(input: string, options: FetchShareBundleOptions = {}): Promise<string> {
  const url = parseShareBundleUrl(input)
  const fetcher = options.fetch ?? (fetch as unknown as ShareBundleFetch)
  const maxChars = options.maxChars ?? SHARE_BUNDLE_URL_MAX_CHARS
  const timeoutMs = options.timeoutMs ?? SHARE_BUNDLE_URL_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetcher(url, {
      method: 'GET',
      headers: { Accept: 'application/json, text/plain;q=0.9' },
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new ShareBundleError('url-http', `share bundle URL returned HTTP ${response.status}`)
    }
    const declared = Number(response.headers.get('content-length') ?? '')
    if (Number.isFinite(declared) && declared > maxChars) {
      throw new ShareBundleError('too-large', `share bundle exceeds ${maxChars} characters`)
    }
    const text = await response.text()
    if (text.length > maxChars) {
      throw new ShareBundleError('too-large', `share bundle exceeds ${maxChars} characters`)
    }
    return text
  } catch (error) {
    if (error instanceof ShareBundleError) throw error
    if (controller.signal.aborted) {
      throw new ShareBundleError('url-timeout', 'share bundle URL request timed out')
    }
    throw new ShareBundleError('url-fetch', error instanceof Error ? error.message : String(error))
  } finally {
    clearTimeout(timer)
  }
}
