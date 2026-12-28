/**
 * Browser-local brand kits: colors, typography, visual style and tone that can
 * be appended to a prompt in one click. Nothing here talks to the host or an
 * upstream provider; persistence and import/export stay in the browser.
 */

export interface BrandKit {
  id: string
  name: string
  style: string
  tone: string
  colors: string[]
  fonts: string[]
  watermark: string
  updatedAt: number
}

export interface BrandKitStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const BRAND_KIT_STORAGE_KEY = 'dsh-imagegen.brand-kits.v1'

export const BRAND_KIT_LIMITS = {
  kits: 20,
  name: 40,
  style: 240,
  tone: 120,
  colors: 6,
  fonts: 4,
  watermark: 80,
} as const

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function stringList(value: unknown, limit: number): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[,，\n]/)
      : []
  const result: string[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const item = entry.trim()
    const key = item.toLocaleLowerCase()
    if (item === '' || seen.has(key)) continue
    seen.add(key)
    result.push(item)
    if (result.length >= limit) break
  }
  return result
}

function normalizeColors(value: unknown): string[] {
  const result: string[] = []
  for (const item of stringList(value, BRAND_KIT_LIMITS.colors * 2)) {
    if (!HEX_COLOR.test(item)) continue
    const color = item.length === 4
      ? `#${item.slice(1).split('').map(char => char + char).join('')}`.toUpperCase()
      : item.toUpperCase()
    if (!result.includes(color)) result.push(color)
    if (result.length >= BRAND_KIT_LIMITS.colors) break
  }
  return result
}

/** Create a stable-enough local id without requiring WebCrypto. */
export function newBrandKitId(now = Date.now()): string {
  return `brand-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Validate and bound one kit coming from a form, storage or an import file. */
export function normalizeBrandKit(input: unknown, now = Date.now()): BrandKit | undefined {
  if (!isRecord(input)) return undefined
  const name = text(input.name, BRAND_KIT_LIMITS.name)
  if (name === '') return undefined
  const id = text(input.id, 64)
  const updatedAt = typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) && input.updatedAt > 0
    ? input.updatedAt
    : now
  return {
    id: id === '' ? newBrandKitId(now) : id,
    name,
    style: text(input.style, BRAND_KIT_LIMITS.style),
    tone: text(input.tone, BRAND_KIT_LIMITS.tone),
    colors: normalizeColors(input.colors),
    fonts: stringList(input.fonts, BRAND_KIT_LIMITS.fonts),
    watermark: text(input.watermark, BRAND_KIT_LIMITS.watermark),
    updatedAt,
  }
}

function normalizeList(value: unknown, now: number): BrandKit[] {
  if (!Array.isArray(value)) return []
  const result: BrandKit[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const kit = normalizeBrandKit(entry, now)
    if (kit === undefined || seen.has(kit.id)) continue
    seen.add(kit.id)
    result.push(kit)
    if (result.length >= BRAND_KIT_LIMITS.kits) break
  }
  return result
}

/** Read kits from a Storage-like object. Corrupt data degrades to an empty list. */
export function loadBrandKits(storage: BrandKitStorage, now = Date.now()): BrandKit[] {
  try {
    const raw = storage.getItem(BRAND_KIT_STORAGE_KEY)
    if (raw === null || raw.trim() === '') return []
    return normalizeList(JSON.parse(raw) as unknown, now)
  } catch {
    return []
  }
}

/** Persist kits as a bounded JSON array. Storage errors propagate to the caller. */
export function saveBrandKits(storage: BrandKitStorage, kits: BrandKit[], now = Date.now()): BrandKit[] {
  const normalized = normalizeList(kits, now)
  storage.setItem(BRAND_KIT_STORAGE_KEY, JSON.stringify(normalized))
  return normalized
}

/** Compact natural-language block appended by the composer button. */
export function brandKitPrompt(kit: BrandKit): string {
  const lines = [`Brand kit: ${kit.name}.`]
  if (kit.style !== '') lines.push(`Visual style: ${kit.style}.`)
  if (kit.tone !== '') lines.push(`Tone: ${kit.tone}.`)
  if (kit.colors.length > 0) lines.push(`Palette: ${kit.colors.join(', ')}.`)
  if (kit.fonts.length > 0) lines.push(`Typography: ${kit.fonts.join(', ')}.`)
  return lines.join('\n')
}

/** Append a kit once; applying the same kit again is a no-op. */
export function appendBrandPrompt(prompt: string, kit: BrandKit): string {
  const snippet = brandKitPrompt(kit)
  if (prompt.includes(snippet)) return prompt
  const trimmed = prompt.trim()
  return trimmed === '' ? snippet : `${trimmed}\n\n${snippet}`
}

/** One-line summary for list rows. */
export function brandKitSummary(kit: BrandKit): string {
  const parts = [kit.style, kit.tone, ...kit.colors].filter(part => part !== '')
  return parts.join(' · ')
}

export function brandKitsToJson(kits: BrandKit[]): string {
  return JSON.stringify({ version: 1, kits }, null, 2)
}

/** Parse exported JSON; invalid envelope throws, invalid entries are skipped. */
export function brandKitsFromJson(input: string, now = Date.now()): BrandKit[] {
  const parsed = JSON.parse(input) as unknown
  const list = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.kits)
      ? parsed.kits
      : undefined
  if (list === undefined) throw new Error('Invalid brand kit file')
  return normalizeList(list, now)
}

/** Import replaces same-id kits, then prepends new ones and obeys the kit cap. */
export function mergeBrandKits(existing: BrandKit[], incoming: BrandKit[], now = Date.now()): BrandKit[] {
  const merged = new Map<string, BrandKit>()
  for (const kit of normalizeList(existing, now)) merged.set(kit.id, kit)
  for (const kit of normalizeList(incoming, now)) merged.set(kit.id, kit)
  return [...merged.values()]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, BRAND_KIT_LIMITS.kits)
}
