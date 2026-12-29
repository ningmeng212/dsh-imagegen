/**
 * Browser-local character cards: a reusable name, prompt prefix and up to
 * three reference thumbnails for keeping one character consistent across
 * edits. Nothing here calls the host or an upstream provider.
 */

export interface CharacterReference {
  name: string
  dataUrl: string
  bytes: number
}

export interface CharacterCard {
  id: string
  name: string
  description: string
  prompt: string
  references: CharacterReference[]
  updatedAt: number
}

export interface CharacterCardStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const CHARACTER_CARD_STORAGE_KEY = 'dsh-imagegen.character-cards.v1'

export const CHARACTER_CARD_LIMITS = {
  cards: 20,
  name: 40,
  description: 160,
  prompt: 1000,
  references: 3,
  referenceName: 80,
  referenceDataUrl: 1_200_000,
} as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** Create a stable-enough local id without requiring WebCrypto. */
export function newCharacterCardId(now = Date.now()): string {
  return `character-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function normalizeReference(value: unknown): CharacterReference | undefined {
  if (!isRecord(value)) return undefined
  const dataUrl = typeof value.dataUrl === 'string' ? value.dataUrl : ''
  if (!/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(dataUrl)) return undefined
  if (dataUrl.length > CHARACTER_CARD_LIMITS.referenceDataUrl) return undefined
  const name = text(value.name, CHARACTER_CARD_LIMITS.referenceName) || 'reference.jpg'
  const bytes = typeof value.bytes === 'number' && Number.isFinite(value.bytes) && value.bytes > 0
    ? Math.floor(value.bytes)
    : Math.max(1, Math.floor(dataUrl.length * 3 / 4))
  return { name, dataUrl, bytes }
}

function normalizeReferences(value: unknown): CharacterReference[] {
  if (!Array.isArray(value)) return []
  const result: CharacterReference[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const reference = normalizeReference(entry)
    if (reference === undefined || seen.has(reference.dataUrl)) continue
    seen.add(reference.dataUrl)
    result.push(reference)
    if (result.length >= CHARACTER_CARD_LIMITS.references) break
  }
  return result
}

/** Validate and bound one card coming from a form or local storage. */
export function normalizeCharacterCard(input: unknown, now = Date.now()): CharacterCard | undefined {
  if (!isRecord(input)) return undefined
  const name = text(input.name, CHARACTER_CARD_LIMITS.name)
  if (name === '') return undefined
  const id = text(input.id, 64)
  const updatedAt = typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) && input.updatedAt > 0
    ? input.updatedAt
    : now
  return {
    id: id === '' ? newCharacterCardId(now) : id,
    name,
    description: text(input.description, CHARACTER_CARD_LIMITS.description),
    prompt: text(input.prompt, CHARACTER_CARD_LIMITS.prompt),
    references: normalizeReferences(input.references),
    updatedAt,
  }
}

function normalizeList(value: unknown, now: number): CharacterCard[] {
  if (!Array.isArray(value)) return []
  const result: CharacterCard[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const card = normalizeCharacterCard(entry, now)
    if (card === undefined || seen.has(card.id)) continue
    seen.add(card.id)
    result.push(card)
    if (result.length >= CHARACTER_CARD_LIMITS.cards) break
  }
  return result
}

/** Read cards from a Storage-like object. Corrupt data degrades to an empty list. */
export function loadCharacterCards(storage: CharacterCardStorage, now = Date.now()): CharacterCard[] {
  try {
    const raw = storage.getItem(CHARACTER_CARD_STORAGE_KEY)
    return raw === null ? [] : normalizeList(JSON.parse(raw) as unknown, now)
  } catch {
    return []
  }
}

/** Persist the normalized list; returns false when storage is unavailable/full. */
export function saveCharacterCards(storage: CharacterCardStorage, cards: unknown, now = Date.now()): boolean {
  const normalized = normalizeList(cards, now)
  try {
    storage.setItem(CHARACTER_CARD_STORAGE_KEY, JSON.stringify(normalized))
    return true
  } catch {
    return false
  }
}

/** Append the character prompt once, keeping an existing user prompt intact. */
export function appendCharacterPrompt(prompt: string, card: Pick<CharacterCard, 'prompt'>): string {
  const addition = card.prompt.trim()
  const current = prompt.trim()
  if (addition === '' || current.includes(addition)) return current
  return current === '' ? addition : `${current}\n\n${addition}`
}

/** One-line summary for card lists. */
export function characterCardSummary(card: CharacterCard): string {
  if (card.description !== '') return card.description
  return card.prompt.replace(/\s+/g, ' ').slice(0, 120)
}
