/**
 * Pure helpers for the local ComfyUI channel: URL normalization, size mapping,
 * a minimal txt2img workflow, and history parsing. Kept framework-free so the
 * engine and tests can share the exact same workflow shape.
 */
import type { GenerateRequest } from './protocol.ts'

export interface ComfyUiImageRef {
  filename: string
  subfolder: string
  type: string
}

export interface ComfyUiWorkflowOptions {
  seed?: number
  steps?: number
  cfg?: number
  sampler?: string
  scheduler?: string
  negativePrompt?: string
}

export const COMFYUI_DEFAULT_NEGATIVE = 'low quality, blurry, watermark'

/** Normalize a ComfyUI URL to the instance root. */
export function comfyUiBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim()
  try {
    const url = new URL(trimmed)
    url.pathname = url.pathname.replace(/\/(?:prompt|view|history(?:\/[^/]*)?)\/?$/i, '') || '/'
    url.search = ''
    url.hash = ''
    return `${url.origin}${url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')}`
  } catch {
    return trimmed.replace(/\/+$/, '').replace(/\/(?:prompt|view|history(?:\/[^/]*)?)$/i, '')
  }
}

/** Map the panel's aspect ratio and quality tiers to ComfyUI latent pixels. */
export function comfyUiSize(request: Pick<GenerateRequest, 'size' | 'quality'>): { width: number; height: number } {
  const quality = request.quality.trim().toLowerCase()
  const base = quality === '2k' ? 1536 : quality === '4k' || quality === '8k' ? 2048 : 1024
  const parts = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(request.size.trim())
  const a = parts === null ? 1 : Number(parts[1])
  const b = parts === null ? 1 : Number(parts[2])
  const scale = base / Math.max(a, b)
  const round = (value: number): number => Math.max(64, Math.round(value / 8) * 8)
  return { width: round(a * scale), height: round(b * scale) }
}

/** Build a minimal txt2img workflow for ComfyUI's /prompt endpoint. */
export function buildComfyUiWorkflow(
  request: Pick<GenerateRequest, 'prompt' | 'size' | 'quality'>,
  model: string,
  options: ComfyUiWorkflowOptions = {},
): Record<string, unknown> {
  const size = comfyUiSize(request)
  const quality = request.quality.trim().toLowerCase()
  const steps = options.steps ?? (quality === '4k' || quality === '8k' ? 40 : quality === '2k' ? 32 : 25)
  const seed = options.seed ?? Math.floor(Math.random() * 1_000_000_000)
  return {
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps,
        cfg: options.cfg ?? 7,
        sampler_name: options.sampler ?? 'euler',
        scheduler: options.scheduler ?? 'normal',
        denoise: 1,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0],
      },
    },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: size.width, height: size.height, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: request.prompt, clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: options.negativePrompt ?? COMFYUI_DEFAULT_NEGATIVE, clip: ['4', 1] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'dsh-imagegen' } },
  }
}

function historyEntryOf(history: unknown, promptId: string): Record<string, unknown> | undefined {
  if (history === null || typeof history !== 'object') return undefined
  const record = history as Record<string, unknown>
  const entry = record[promptId]
  return entry !== null && typeof entry === 'object' ? entry as Record<string, unknown> : undefined
}

/** Extract the image references from one ComfyUI history response. */
export function comfyUiHistoryImages(history: unknown, promptId: string): ComfyUiImageRef[] {
  const entry = historyEntryOf(history, promptId)
  if (entry === undefined) return []
  const outputs = entry.outputs
  if (outputs === null || typeof outputs !== 'object') return []
  const seen = new Set<string>()
  const images: ComfyUiImageRef[] = []
  for (const output of Object.values(outputs as Record<string, unknown>)) {
    if (output === null || typeof output !== 'object') continue
    const list = (output as { images?: unknown }).images
    if (!Array.isArray(list)) continue
    for (const item of list) {
      if (item === null || typeof item !== 'object') continue
      const image = item as Record<string, unknown>
      if (typeof image.filename !== 'string' || image.filename.trim() === '') continue
      const filename = image.filename
      const subfolder = typeof image.subfolder === 'string' ? image.subfolder : ''
      const type = typeof image.type === 'string' ? image.type : 'output'
      const key = `${filename}\u0000${subfolder}\u0000${type}`
      if (seen.has(key)) continue
      seen.add(key)
      images.push({ filename, subfolder, type })
    }
  }
  return images
}

/** Surface ComfyUI's execution failure when the history entry recorded one. */
export function comfyUiHistoryError(history: unknown, promptId: string): string | undefined {
  const entry = historyEntryOf(history, promptId)
  if (entry === undefined) return undefined
  const status = entry.status
  if (status !== null && typeof status === 'object') {
    const record = status as Record<string, unknown>
    if (typeof record.status_str === 'string' && record.status_str.toLowerCase() === 'error') {
      const messages = Array.isArray(record.messages) ? record.messages : []
      for (const message of messages) {
        if (!Array.isArray(message) || message.length < 2) continue
        const detail = message[1]
        if (detail !== null && typeof detail === 'object') {
          const data = (detail as { data?: unknown }).data
          if (data !== null && typeof data === 'object') {
            const exception = (data as { exception_message?: unknown }).exception_message
            if (typeof exception === 'string' && exception.trim() !== '') return exception.trim()
          }
        }
      }
      return 'ComfyUI 执行失败'
    }
  }
  return undefined
}

/** Build the /view URL used to download one ComfyUI output image. */
export function comfyUiViewUrl(baseUrl: string, image: ComfyUiImageRef): string {
  const params = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder, type: image.type })
  return `${comfyUiBaseUrl(baseUrl)}/view?${params.toString()}`
}
