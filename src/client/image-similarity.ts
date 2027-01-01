/**
 * Perceptual similarity for gallery images, computed entirely in the browser.
 *
 * Difference hash (dHash): downscale the image to a 9x8 grid, compare each
 * pixel with its right neighbour and keep the 64 comparison bits. Two images
 * whose bits differ in few positions have a similar composition and color
 * layout, which is enough to group variations, uploads and re-renders of the
 * same picture without uploading anything to the host.
 */

export const DHASH_WIDTH = 9
export const DHASH_HEIGHT = 8
export const DHASH_BITS = (DHASH_WIDTH - 1) * DHASH_HEIGHT
export const DHASH_PATTERN = /^[0-9a-f]{16}$/
export const SIMILAR_NEAR_DISTANCE = 18
export const SIMILAR_MAX_RESULTS = 24
export const SIMILAR_CACHE_KEY = 'dsh-imagegen:gallery-dhash:v1'

export interface DHashStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

/** Hash from a 9x8 RGBA pixel buffer (e.g. canvas `getImageData`). */
export function dhashFromRgba(data: Uint8ClampedArray | number[], width = DHASH_WIDTH, height = DHASH_HEIGHT): string {
  if (width < 2 || height < 1 || data.length < width * height * 4) throw new Error('dHash input does not match its grid')
  let hash = ''
  let nibble = 0
  let bitCount = 0
  const luminance = (index: number): number => data[index]! * 0.299 + data[index + 1]! * 0.587 + data[index + 2]! * 0.114
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width - 1; x++) {
      const left = luminance((y * width + x) * 4)
      const right = luminance((y * width + x + 1) * 4)
      nibble = (nibble << 1) | (left > right ? 1 : 0)
      bitCount += 1
      if (bitCount === 4) {
        hash += nibble.toString(16)
        nibble = 0
        bitCount = 0
      }
    }
  }
  if (bitCount > 0) hash += (nibble << (4 - bitCount)).toString(16)
  return hash
}

/** Hamming distance between two equal-format hashes (0..64). */
export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return DHASH_BITS
  let distance = 0
  for (let index = 0; index < a.length; index++) {
    const xor = Number.parseInt(a[index]!, 16) ^ Number.parseInt(b[index]!, 16)
    if (Number.isNaN(xor)) return DHASH_BITS
    let value = xor
    while (value > 0) {
      distance += value & 1
      value >>= 1
    }
  }
  return distance
}

/** Cache key per image: the id plus the exact URL whose bytes are hashed. */
export function galleryHashCacheKey(entryId: string, image: { url: string; thumbUrl?: string }): string {
  return `${entryId}:${image.thumbUrl ?? image.url}`
}

function defaultStorage(): DHashStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

/** Read the persisted hash cache, dropping malformed entries. */
export function readDhashCache(storage: DHashStorage | undefined = defaultStorage()): Record<string, string> {
  if (storage === undefined) return {}
  try {
    const raw = storage.getItem(SIMILAR_CACHE_KEY)
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const cache: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && DHASH_PATTERN.test(value)) cache[key] = value
    }
    return cache
  } catch {
    return {}
  }
}

export function writeDhashCache(cache: Record<string, string>, storage: DHashStorage | undefined = defaultStorage()): void {
  if (storage === undefined) return
  try { storage.setItem(SIMILAR_CACHE_KEY, JSON.stringify(cache)) } catch { /* quota or private mode */ }
}

/** Rank gallery entries by similarity to a target hash. */
export function rankSimilarImages(
  targetHash: string,
  entries: ReadonlyArray<{ id: string; hash: string }>,
  options: { threshold?: number; maxResults?: number } = {},
): string[] {
  const threshold = options.threshold ?? SIMILAR_NEAR_DISTANCE
  const maxResults = Math.max(1, options.maxResults ?? SIMILAR_MAX_RESULTS)
  const scored = entries
    .map(entry => ({ id: entry.id, distance: hammingDistance(targetHash, entry.hash) }))
    .sort((a, b) => a.distance - b.distance)
  const nearest = scored.filter(entry => entry.distance <= threshold)
  const picked = nearest.length >= 2 ? nearest : scored.slice(0, Math.min(5, scored.length))
  return picked.slice(0, maxResults).map(entry => entry.id)
}

/** Decode an image URL into a dHash inside the browser. */
export async function dhashImageUrl(url: string): Promise<string | undefined> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return undefined
  const loaded = await new Promise<HTMLImageElement | undefined>(resolve => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => { resolve(image) }
    image.onerror = () => { resolve(undefined) }
    image.src = url
  })
  if (loaded === undefined) return undefined
  const canvas = document.createElement('canvas')
  canvas.width = DHASH_WIDTH
  canvas.height = DHASH_HEIGHT
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) return undefined
  try {
    context.drawImage(loaded, 0, 0, DHASH_WIDTH, DHASH_HEIGHT)
    return dhashFromRgba(context.getImageData(0, 0, DHASH_WIDTH, DHASH_HEIGHT).data)
  } catch {
    return undefined
  }
}
