/**
 * Native adapters for providers that do not speak the OpenAI Images API:
 * Fal.ai (`fal.run` sync endpoints) and Stability AI (`/v2beta/stable-image`).
 *
 * Framework-free so the engine and unit tests can drive them directly. The
 * engine handles task-level timeout, retry and fan-out; these functions make
 * exactly one image request and return its normalized image bytes.
 */

import { ImageGenError } from './image-gen-error.ts'
import { detectImageMime } from './image-format.ts'
import type { GeneratedImage, GenerateRequest } from './protocol.ts'

/** One single-image call into a native provider. */
export interface NativeProviderCall {
  baseUrl: string
  apiKey: string
  model: string
  request: GenerateRequest
  /** Combined caller + timeout signal owned by the engine. */
  signal?: AbortSignal
  /** Original task signal, used to distinguish cancellation from timeout. */
  callerSignal?: AbortSignal
  apiUrlFull?: boolean
  timeoutMs: number
}

/** Pixel dimensions Fal accepts in its `image_size` object. */
export interface FalImageSize {
  width: number
  height: number
}

function round8(value: number): number {
  return Math.max(256, Math.round(value / 8) * 8)
}

/**
 * Map the panel's aspect ratio and clarity tiers onto Fal's pixel object.
 * Fal caps common endpoints around 1440–2048 px on the long edge, so 4K/8K
 * requests reuse the 2K (2048) budget instead of sending oversized dimensions.
 */
export function falImageSize(request: Pick<GenerateRequest, 'size' | 'quality'>): FalImageSize | undefined {
  const ratio = request.size.trim()
  if (ratio === '' || ratio === 'auto') return undefined
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio)
  if (match === null) return undefined
  const a = Number(match[1])
  const b = Number(match[2])
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return undefined
  const quality = request.quality.trim().toLowerCase()
  const base = quality === '1k' ? 1024 : quality === '2k' ? 1536 : 2048
  const scale = base / Math.max(a, b)
  return { width: round8(a * scale), height: round8(b * scale) }
}

/** Fal image-to-image endpoints usually append `/image-to-image` to the model. */
export function falEditModel(model: string): string {
  const trimmed = model.trim().replace(/\/+$/, '')
  return /(?:image-to-image|kontext|edit|redux|fill|inpaint)/i.test(trimmed) ? trimmed : `${trimmed}/image-to-image`
}

/** Resolve the Fal endpoint URL. `apiUrlFull` treats the channel URL verbatim. */
export function falEndpoint(baseUrl: string, model: string, mode: GenerateRequest['mode'], apiUrlFull = false): string {
  if (apiUrlFull) return baseUrl.trim()
  const root = baseUrl.trim().replace(/\/+$/, '')
  let target = model.trim().replace(/^\/+/, '')
  if (mode === 'edit') target = falEditModel(target)
  if (root.endsWith('/fal-ai') && target.startsWith('fal-ai/')) target = target.slice('fal-ai/'.length)
  return `${root}/${target}`
}

/** JSON body for a Fal model request (always one image per call). */
export function falRequestBody(request: GenerateRequest): Record<string, unknown> {
  const body: Record<string, unknown> = { prompt: request.prompt, num_images: 1 }
  const size = falImageSize(request)
  if (size !== undefined) body.image_size = size
  if (request.mode === 'edit') {
    if (typeof request.image !== 'string' || request.image === '') {
      throw new ImageGenError('图生图需要上传参考图片', 'edit-image-missing')
    }
    body.image_url = request.image
    body.strength = 0.85
  }
  return body
}

function parseDataUrl(value: string): { mime: string; base64: string } | undefined {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(value.trim())
  if (match === null || match[3] === undefined || match[2] === undefined) return undefined
  return { mime: match[1] ?? 'application/octet-stream', base64: match[3] }
}

function errorDetail(payload: unknown): string | undefined {
  if (typeof payload === 'string' && payload.trim() !== '') return payload.trim()
  if (payload === null || typeof payload !== 'object') return undefined
  const record = payload as Record<string, unknown>
  for (const field of ['detail', 'message', 'error'] as const) {
    const value = record[field]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
    if (value !== null && typeof value === 'object') {
      const nested = errorDetail(value)
      if (nested !== undefined) return nested
    }
  }
  const errors = record.errors
  if (Array.isArray(errors)) {
    const first = errorDetail(errors[0])
    if (first !== undefined) return first
  }
  return undefined
}

function connectionError(error: unknown, call: NativeProviderCall): ImageGenError {
  if (call.signal?.aborted === true || call.callerSignal?.aborted === true) {
    if (call.callerSignal?.aborted === true) return new ImageGenError('任务已取消', 'cancelled')
    return new ImageGenError(`上游接口响应超时（${Math.round(call.timeoutMs / 1000)} 秒）`, 'upstream-timeout')
  }
  const detail = error instanceof Error ? error.message : String(error)
  return new ImageGenError(`无法连接上游接口：${detail}`, 'upstream-unreachable')
}

async function requestFetch(url: string, init: RequestInit, call: NativeProviderCall): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (error) {
    throw connectionError(error, call)
  }
}

async function readBodyText(response: Response, call: NativeProviderCall): Promise<string> {
  try {
    return await response.text()
  } catch (error) {
    throw connectionError(error, call)
  }
}

function imageFromBase64(value: string, mimeHint?: string): GeneratedImage {
  const parsed = parseDataUrl(value)
  const base64 = parsed?.base64 ?? value
  const bytes = Buffer.from(base64, 'base64')
  const mime = detectImageMime(bytes) ?? (mimeHint?.startsWith('image/') === true ? mimeHint.split(';')[0] : undefined)
  if (mime === undefined) throw new ImageGenError('上游返回了无法识别的图片数据', 'upstream-invalid')
  return { b64: bytes.toString('base64'), mime }
}

async function downloadImage(url: string, call: NativeProviderCall): Promise<GeneratedImage> {
  const response = await requestFetch(url, { headers: { accept: 'image/*' }, signal: call.signal }, call)
  if (!response.ok) {
    throw new ImageGenError(`下载生成结果失败（HTTP ${response.status}）`, 'upstream-rejected', response.status)
  }
  let bytes: Buffer
  try {
    bytes = Buffer.from(await response.arrayBuffer())
  } catch (error) {
    throw connectionError(error, call)
  }
  const mime = detectImageMime(bytes)
  if (mime === undefined) throw new ImageGenError('上游返回了无法识别的图片数据', 'upstream-invalid', response.status)
  return { b64: bytes.toString('base64'), mime }
}

interface FalResultRef {
  url?: string
  b64?: string
  mime?: string
}

function falResultRefs(payload: unknown): FalResultRef[] {
  if (payload === null || typeof payload !== 'object') return []
  const record = payload as Record<string, unknown>
  const raw = Array.isArray(record.images)
    ? record.images
    : record.image !== undefined
      ? [record.image]
      : []
  const refs: FalResultRef[] = []
  for (const item of raw) {
    if (typeof item === 'string') {
      if (item.startsWith('data:')) refs.push({ b64: item })
      else if (/^https?:\/\//i.test(item)) refs.push({ url: item })
      else refs.push({ b64: item })
    } else if (item !== null && typeof item === 'object') {
      const entry = item as Record<string, unknown>
      const url = entry.url
      const b64 = entry.b64_json ?? entry.base64 ?? entry.data
      if (typeof url === 'string' && url !== '') refs.push({ url, ...typeof entry.content_type === 'string' ? { mime: entry.content_type } : {} })
      else if (typeof b64 === 'string' && b64 !== '') refs.push({ b64, ...typeof entry.content_type === 'string' ? { mime: entry.content_type } : {} })
    }
  }
  return refs
}

/** Parse one Fal response payload into normalized images (no network). */
export async function parseFalResponse(payload: unknown, call?: Pick<NativeProviderCall, 'signal' | 'callerSignal' | 'timeoutMs'>): Promise<GeneratedImage[]> {
  const refs = falResultRefs(payload)
  if (refs.length === 0) throw new ImageGenError('Fal 响应中没有可用的图片结果', 'upstream-empty')
  const images: GeneratedImage[] = []
  for (const ref of refs) {
    if (ref.b64 !== undefined) images.push(imageFromBase64(ref.b64, ref.mime))
    else if (ref.url !== undefined) {
      if (call === undefined) throw new ImageGenError('缺少下载信号', 'generate-failed')
      images.push(await downloadImage(ref.url, call as NativeProviderCall))
    }
  }
  if (images.length === 0) throw new ImageGenError('Fal 响应中没有可用的图片结果', 'upstream-empty')
  return images
}

/** One Fal sync call. */
export async function generateFalImages(call: NativeProviderCall): Promise<GeneratedImage[]> {
  const url = falEndpoint(call.baseUrl, call.model, call.request.mode, call.apiUrlFull === true)
  const body = JSON.stringify(falRequestBody(call.request))
  const response = await requestFetch(url, {
    method: 'POST',
    headers: {
      authorization: `Key ${call.apiKey.trim()}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body,
    signal: call.signal,
  }, call)
  const text = await readBodyText(response, call)
  let payload: unknown
  try {
    payload = text === '' ? undefined : JSON.parse(text)
  } catch {
    if (!response.ok) throw new ImageGenError(`Fal 拒绝请求（HTTP ${response.status}）`, 'upstream-rejected', response.status)
    throw new ImageGenError('Fal 返回了非 JSON 响应', 'upstream-invalid', response.status)
  }
  if (!response.ok) {
    const detail = errorDetail(payload)
    throw new ImageGenError(`${detail === undefined ? 'Fal 拒绝请求' : detail}（HTTP ${response.status}）`, 'upstream-rejected', response.status)
  }
  return parseFalResponse(payload, call)
}

export interface StabilityTarget {
  kind: 'ultra' | 'core' | 'sd3'
  model?: string
}

/** Map a user-entered Stability model id to its generation endpoint. */
export function stabilityTarget(model: string): StabilityTarget {
  const lower = model.trim().toLowerCase()
  if (/^stable-image-ultra(?:[-_.]|$)/.test(lower)) return { kind: 'ultra' }
  if (/^stable-image-core(?:[-_.]|$)/.test(lower)) return { kind: 'core' }
  const id = lower.slice(lower.lastIndexOf('/') + 1)
  const normalized = id.startsWith('stable-diffusion-3.5-')
    ? `sd3.5-${id.slice('stable-diffusion-3.5-'.length)}`
    : id
  return { kind: 'sd3', model: normalized === '' ? undefined : normalized }
}

const STABILITY_RATIO_ALIASES: Record<string, string> = {
  '3:4': '4:5',
  '4:3': '5:4',
}

/** The Stability API accepts its own aspect-ratio vocabulary. */
export function stabilityAspectRatio(ratio: string): string | undefined {
  const trimmed = ratio.trim()
  if (trimmed === '' || trimmed === 'auto') return undefined
  return STABILITY_RATIO_ALIASES[trimmed] ?? trimmed
}

/** Resolve a Stability API base URL to the requested generation endpoint. */
export function stabilityEndpoint(baseUrl: string, kind: StabilityTarget['kind'], apiUrlFull = false): string {
  if (apiUrlFull) return baseUrl.trim()
  const root = baseUrl.trim().replace(/\/+$/, '')
  if (/\/generate\/(?:ultra|core|sd3)$/i.test(root)) return root.replace(/\/(?:ultra|core|sd3)$/i, `/${kind}`)
  if (/\/stable-image\/generate$/i.test(root)) return `${root}/${kind}`
  if (/\/stable-image$/i.test(root)) return `${root}/generate/${kind}`
  if (/\/v2beta$/i.test(root)) return `${root}/stable-image/generate/${kind}`
  return `${root}/v2beta/stable-image/generate/${kind}`
}

function mimeExtension(mime: string): string {
  const normalized = mime.split(';')[0]!.trim().toLowerCase()
  if (normalized === 'image/jpeg') return 'jpg'
  if (normalized === 'image/webp') return 'webp'
  return 'png'
}

/** One Stability image call (Ultra/Core text-to-image, SD3.5 text/image-to-image). */
export async function generateStabilityImages(call: NativeProviderCall): Promise<GeneratedImage[]> {
  const target = stabilityTarget(call.model)
  const url = stabilityEndpoint(call.baseUrl, target.kind, call.apiUrlFull === true)
  const form = new FormData()
  form.append('prompt', call.request.prompt)
  form.append('output_format', 'png')
  const ratio = stabilityAspectRatio(call.request.size)
  if (ratio !== undefined) form.append('aspect_ratio', ratio)
  if (target.kind === 'sd3' && target.model !== undefined) form.append('model', target.model)
  if (call.request.mode === 'edit') {
    if (target.kind !== 'sd3') {
      throw new ImageGenError('Stability AI 图生图仅支持 SD3.5 模型（sd3.5-large / -medium / -turbo）', 'edit-unsupported')
    }
    if (typeof call.request.image !== 'string' || call.request.image === '') {
      throw new ImageGenError('图生图需要上传参考图片', 'edit-image-missing')
    }
    const parsed = parseDataUrl(call.request.image)
    if (parsed === undefined) throw new ImageGenError('参考图片格式无效', 'edit-image-invalid')
    const bytes = Buffer.from(parsed.base64, 'base64')
    form.append('mode', 'image-to-image')
    form.append('image', new Blob([bytes], { type: parsed.mime }), `reference.${mimeExtension(parsed.mime)}`)
    form.append('strength', '0.75')
  }
  const response = await requestFetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${call.apiKey.trim()}`,
      accept: 'application/json',
    },
    body: form,
    signal: call.signal,
  }, call)
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (response.ok && contentType.startsWith('image/')) {
    let bytes: Buffer
    try {
      bytes = Buffer.from(await response.arrayBuffer())
    } catch (error) {
      throw connectionError(error, call)
    }
    const mime = detectImageMime(bytes) ?? contentType.split(';')[0]!.trim()
    return [{ b64: bytes.toString('base64'), mime }]
  }
  const text = await readBodyText(response, call)
  let payload: unknown
  try {
    payload = text === '' ? undefined : JSON.parse(text)
  } catch {
    if (!response.ok) throw new ImageGenError(`Stability AI 拒绝请求（HTTP ${response.status}）`, 'upstream-rejected', response.status)
    throw new ImageGenError('Stability AI 返回了非 JSON 响应', 'upstream-invalid', response.status)
  }
  if (!response.ok) {
    const detail = errorDetail(payload)
    throw new ImageGenError(`${detail === undefined ? 'Stability AI 拒绝请求' : detail}（HTTP ${response.status}）`, 'upstream-rejected', response.status)
  }
  const record = payload !== null && typeof payload === 'object' ? payload as Record<string, unknown> : {}
  const base64 = record.image
  if (typeof base64 === 'string' && base64 !== '') return [imageFromBase64(base64, typeof record.mime === 'string' ? record.mime : undefined)]
  const finish = typeof record.finish_reason === 'string' ? record.finish_reason : undefined
  if (finish !== undefined && finish.toUpperCase() !== 'SUCCESS') {
    throw new ImageGenError(`Stability AI 未完成生成：${finish}`, 'content-filtered')
  }
  throw new ImageGenError('Stability AI 响应中没有可用的图片结果', 'upstream-empty')
}
