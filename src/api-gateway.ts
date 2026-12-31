/**
 * External API gateway primitives: named bearer keys and the translation
 * between OpenAI-compatible image requests and the host's GenerateRequest.
 *
 * Only SHA-256 digests of gateway keys are persisted. The raw key is returned
 * once at creation time and never comes back from the list route.
 */

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import type { GatewayKeyCreateResult, GatewayKeyOverview, GatewayKeyRecord, GenerateRequest, GenerateResult } from './protocol.ts'

export const GATEWAY_KEY_PREFIX = 'dshimg_'
export const GATEWAY_KEY_LIMIT = 20
export const GATEWAY_KEY_TOTAL_LIMIT = 60
const GATEWAY_KEY_NAME_MAX = 60
const GATEWAY_PROMPT_MAX = 32_000
const GATEWAY_MODEL_MAX = 120

/** Native quality tiers accepted by the OpenAI-compatible gateway. */
export const GATEWAY_QUALITY_TIERS = ['auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const
/** Plugin clarity tiers accepted as a convenience extension. */
export const GATEWAY_CLARITY_TIERS = ['1k', '2k', '4k'] as const
/** Supported panel aspect-ratio strings. */
export const GATEWAY_SIZES = ['auto', '1:1', '3:4', '4:3', '9:16', '2:3', '3:2', '16:9', '21:9'] as const

const PIXEL_SIZE_TO_RATIO: Readonly<Record<string, string>> = {
  '1024x1024': '1:1',
  '1536x1024': '3:2',
  '1024x1536': '2:3',
  '1792x1024': '16:9',
  '1024x1792': '9:16',
  '2048x2048': '1:1',
}

interface StoredGatewayKey extends GatewayKeyRecord {
  hash: string
}

interface StoreFile {
  version: 1
  keys: StoredGatewayKey[]
}

export class GatewayError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'GatewayError'
    this.code = code
  }
}

function storeFile(root: string): string { return path.join(root, 'api-keys.json') }

let pendingMutation: Promise<unknown> = Promise.resolve()
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingMutation.then(operation, operation)
  pendingMutation = next.then(() => undefined, () => undefined)
  return next
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function emptyStore(): StoreFile {
  return { version: 1, keys: [] }
}

function readStoredKey(value: unknown): StoredGatewayKey | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || raw.id === '') return undefined
  if (typeof raw.name !== 'string' || raw.name === '') return undefined
  if (typeof raw.prefix !== 'string' || !raw.prefix.startsWith(GATEWAY_KEY_PREFIX)) return undefined
  if (typeof raw.hash !== 'string' || !/^[0-9a-f]{64}$/i.test(raw.hash)) return undefined
  if (typeof raw.createdAt !== 'number' || !Number.isFinite(raw.createdAt) || raw.createdAt <= 0) return undefined
  const revokedAt = typeof raw.revokedAt === 'number' && Number.isFinite(raw.revokedAt) && raw.revokedAt > 0
    ? raw.revokedAt
    : undefined
  return {
    id: raw.id.slice(0, 120),
    name: raw.name.slice(0, GATEWAY_KEY_NAME_MAX),
    prefix: raw.prefix.slice(0, GATEWAY_KEY_PREFIX.length + 8),
    hash: raw.hash.toLowerCase(),
    createdAt: raw.createdAt,
    ...revokedAt === undefined ? {} : { revokedAt },
  }
}

async function readStore(root: string): Promise<StoreFile> {
  try {
    const raw = JSON.parse(await fs.readFile(storeFile(root), 'utf8')) as { version?: unknown; keys?: unknown }
    if (raw.version !== 1 || !Array.isArray(raw.keys)) return emptyStore()
    const keys = raw.keys.map(readStoredKey).filter((key): key is StoredGatewayKey => key !== undefined)
    return { version: 1, keys: keys.slice(0, GATEWAY_KEY_TOTAL_LIMIT) }
  } catch {
    return emptyStore()
  }
}

async function writeStore(root: string, store: StoreFile): Promise<void> {
  await fs.mkdir(root, { recursive: true })
  const target = storeFile(root)
  const temp = `${target}.${randomUUID()}.tmp`
  await fs.writeFile(temp, JSON.stringify(store, null, 2), 'utf8')
  await fs.rename(temp, target)
}

function publicRecord(key: StoredGatewayKey): GatewayKeyRecord {
  return {
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    createdAt: key.createdAt,
    ...key.revokedAt === undefined ? {} : { revokedAt: key.revokedAt },
  }
}

function overviewOf(keys: StoredGatewayKey[], trustedHost: boolean): GatewayKeyOverview {
  return {
    keys: keys
      .slice()
      .sort((left, right) => right.createdAt - left.createdAt)
      .map(publicRecord),
    trustedHost,
  }
}

/** List keys without their secret material. Safe to send to the browser. */
export async function listGatewayKeys(root = imageDataRoot(), trustedHost = false): Promise<GatewayKeyOverview> {
  return overviewOf((await readStore(root)).keys, trustedHost)
}

/** Create a named key, returning the raw Bearer token exactly once. */
export async function createGatewayKey(
  input: { name?: string },
  root = imageDataRoot(),
  now = Date.now(),
): Promise<GatewayKeyCreateResult> {
  return await mutate(async () => {
    const store = await readStore(root)
    const active = store.keys.filter(key => key.revokedAt === undefined)
    if (active.length >= GATEWAY_KEY_LIMIT) {
      throw new GatewayError('key-limit', `最多只能保留 ${GATEWAY_KEY_LIMIT} 个启用中的 API 密钥`)
    }
    // Revoked entries are retained for display, but keep the file bounded.
    while (store.keys.length >= GATEWAY_KEY_TOTAL_LIMIT) {
      const oldestRevoked = store.keys
        .filter(key => key.revokedAt !== undefined)
        .sort((left, right) => (left.revokedAt ?? 0) - (right.revokedAt ?? 0))[0]
      if (oldestRevoked === undefined) break
      store.keys = store.keys.filter(key => key.id !== oldestRevoked.id)
      if (store.keys.length < GATEWAY_KEY_TOTAL_LIMIT) break
    }
    if (store.keys.length >= GATEWAY_KEY_TOTAL_LIMIT) {
      throw new GatewayError('key-limit', `API 密钥记录已达 ${GATEWAY_KEY_TOTAL_LIMIT} 个上限，请先撤销旧密钥`)
    }
    const secret = `${GATEWAY_KEY_PREFIX}${randomBytes(24).toString('base64url')}`
    const name = typeof input.name === 'string' && input.name.trim() !== ''
      ? input.name.trim().slice(0, GATEWAY_KEY_NAME_MAX)
      : `API Key ${active.length + 1}`
    const record: StoredGatewayKey = {
      id: randomUUID(),
      name,
      prefix: secret.slice(0, GATEWAY_KEY_PREFIX.length + 8),
      hash: sha256(secret),
      createdAt: now,
    }
    store.keys.push(record)
    await writeStore(root, store)
    return { key: secret, record: publicRecord(record), overview: overviewOf(store.keys, false) }
  })
}

/** Mark one key as revoked. Missing ids raise a stable error; repeated revokes succeed. */
export async function revokeGatewayKey(
  id: string,
  root = imageDataRoot(),
  now = Date.now(),
): Promise<GatewayKeyOverview> {
  return await mutate(async () => {
    const store = await readStore(root)
    const key = store.keys.find(candidate => candidate.id === id)
    if (key === undefined) throw new GatewayError('key-not-found', 'API 密钥不存在')
    if (key.revokedAt === undefined) {
      key.revokedAt = now
      await writeStore(root, store)
    }
    return overviewOf(store.keys, false)
  })
}

/** Extract a Bearer token from an Authorization header (case-insensitive scheme). */
export function gatewayTokenFromAuthorization(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string') return undefined
  const match = /^Bearer\s+(\S+)$/i.exec(raw.trim())
  if (match === null || match[1] === undefined) return undefined
  return match[1].length <= 256 ? match[1] : undefined
}

/** Verify a raw key and return its public record, or undefined when invalid/revoked. */
export async function verifyGatewayKey(token: string, root = imageDataRoot()): Promise<GatewayKeyRecord | undefined> {
  if (token === '' || !token.startsWith(GATEWAY_KEY_PREFIX)) return undefined
  const digest = Buffer.from(sha256(token), 'hex')
  const store = await readStore(root)
  for (const key of store.keys) {
    if (key.revokedAt !== undefined) continue
    const stored = Buffer.from(key.hash, 'hex')
    if (stored.length === digest.length && timingSafeEqual(stored, digest)) return publicRecord(key)
  }
  return undefined
}

/**
 * Normalize an OpenAI `size` value to the plugin's ratio vocabulary. Pixel
 * sizes accepted by the OpenAI API map to their closest supported ratio.
 */
export function gatewaySize(value: unknown): string | undefined {
  if (value === undefined || value === null) return 'auto'
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().toLowerCase()
  if (trimmed === '' || trimmed === 'auto') return 'auto'
  if ((GATEWAY_SIZES as readonly string[]).includes(trimmed)) return trimmed
  return PIXEL_SIZE_TO_RATIO[trimmed]
}

function gatewayNativeTier(value: string): string | undefined {
  return (GATEWAY_QUALITY_TIERS as readonly string[]).includes(value) ? value : undefined
}

/**
 * Translate an OpenAI-compatible images/generations body. Returns a request
 * with an empty model/channel so the route can let resolveChannelRequest pick
 * the configured channel.
 */
export function parseGatewayImageRequest(body: unknown):
  | { ok: true; request: GenerateRequest }
  | { ok: false; code: string; message: string } {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, code: 'invalid-request', message: 'JSON body must be an object' }
  }
  const raw = body as Record<string, unknown>
  const prompt = typeof raw.prompt === 'string' ? raw.prompt.trim() : ''
  if (prompt === '') return { ok: false, code: 'invalid-prompt', message: 'prompt is required' }
  if (prompt.length > GATEWAY_PROMPT_MAX) return { ok: false, code: 'invalid-prompt', message: 'prompt is too long' }

  let model = typeof raw.model === 'string' ? raw.model.trim() : ''
  if (model === 'auto') model = ''
  if (model.length > GATEWAY_MODEL_MAX) return { ok: false, code: 'invalid-model', message: 'model name is too long' }

  const size = gatewaySize(raw.size)
  if (size === undefined) {
    return { ok: false, code: 'invalid-size', message: `size must be one of ${GATEWAY_SIZES.join(', ')} or a supported pixel size` }
  }

  let quality = 'auto'
  let qualityTier: string | undefined
  if (raw.quality !== undefined && typeof raw.quality !== 'string') {
    return { ok: false, code: 'invalid-quality', message: 'quality must be a string' }
  }
  const requestedQuality = typeof raw.quality === 'string' ? raw.quality.trim().toLowerCase() : ''
  if (requestedQuality === '' || requestedQuality === 'auto') {
    quality = 'auto'
  } else if ((GATEWAY_CLARITY_TIERS as readonly string[]).includes(requestedQuality)) {
    quality = requestedQuality
  } else if (requestedQuality === 'standard') {
    quality = '2k'
  } else if (requestedQuality === 'hd') {
    quality = '4k'
  } else if (requestedQuality === 'low') {
    quality = '1k'
    qualityTier = 'low'
  } else if (requestedQuality === 'medium') {
    quality = '2k'
    qualityTier = 'medium'
  } else if (requestedQuality === 'high') {
    quality = '4k'
    qualityTier = 'high'
  } else if (requestedQuality === 'xhigh' || requestedQuality === 'max') {
    quality = '4k'
    qualityTier = requestedQuality
  } else {
    return { ok: false, code: 'invalid-quality', message: 'quality must be auto, low, medium, high, xhigh, max, 1k, 2k, standard or hd' }
  }

  const rawTier = typeof raw.quality_tier === 'string'
    ? raw.quality_tier
    : typeof raw.qualityTier === 'string'
      ? raw.qualityTier
      : undefined
  if (rawTier !== undefined && rawTier.trim() !== '') {
    const tier = gatewayNativeTier(rawTier.trim().toLowerCase())
    if (tier === undefined) {
      return { ok: false, code: 'invalid-quality-tier', message: 'quality_tier must be auto, low, medium, high, xhigh or max' }
    }
    qualityTier = tier
  }

  const rawN = raw.n
  let n = 1
  if (rawN !== undefined) {
    if (typeof rawN !== 'number' || !Number.isInteger(rawN) || rawN < 1 || rawN > 4) {
      return { ok: false, code: 'invalid-n', message: 'n must be an integer between 1 and 4' }
    }
    n = rawN
  }

  let detail = ''
  if (raw.detail !== undefined) {
    if (raw.detail !== '' && raw.detail !== 'standard' && raw.detail !== 'high') {
      return { ok: false, code: 'invalid-detail', message: 'detail must be empty, standard or high' }
    }
    detail = raw.detail
  }

  if (raw.response_format !== undefined && raw.response_format !== 'b64_json') {
    return { ok: false, code: 'unsupported-response-format', message: 'only response_format=b64_json is supported' }
  }

  return {
    ok: true,
    request: {
      mode: 'text',
      model,
      prompt,
      size,
      quality,
      ...qualityTier === undefined ? {} : { qualityTier },
      n,
      detail,
    },
  }
}

/** Shape a GenerateResult as an OpenAI-compatible images/generations response. */
export function gatewayImageResponse(
  result: Pick<GenerateResult, 'images'>,
  created = Math.floor(Date.now() / 1000),
): { created: number; data: Array<{ b64_json: string; revised_prompt?: string }> } {
  return {
    created,
    data: result.images.map(image => ({
      b64_json: image.b64,
      ...image.revisedPrompt === undefined ? {} : { revised_prompt: image.revisedPrompt },
    })),
  }
}

/** Shape a list of model aliases as an OpenAI-compatible /v1/models response. */
export function gatewayModelsResponse(models: Array<{ id: string; owned_by?: string }>): {
  object: 'list'
  data: Array<{ id: string; object: 'model'; created: number; owned_by: string }>
} {
  return {
    object: 'list',
    data: models.map(model => ({
      id: model.id,
      object: 'model' as const,
      created: 0,
      owned_by: model.owned_by ?? 'dsh-imagegen',
    })),
  }
}
