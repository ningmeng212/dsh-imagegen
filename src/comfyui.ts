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
  /** Uploaded /input image filename used by img2img workflows. */
  image?: string
  /** Denoise strength for img2img workflows (default 0.65). */
  denoise?: number
}

export const COMFYUI_DEFAULT_NEGATIVE = 'low quality, blurry, watermark'

export const COMFYUI_WORKFLOW_PLACEHOLDERS = [
  'model', 'prompt', 'negative', 'width', 'height', 'seed', 'steps', 'cfg', 'sampler', 'scheduler', 'image', 'denoise',
] as const

export type ComfyUiWorkflowPlaceholder = (typeof COMFYUI_WORKFLOW_PLACEHOLDERS)[number]

export const COMFYUI_WORKFLOW_LIMITS = {
  workflows: 30,
  workflowChars: 200_000,
  nameChars: 60,
  descriptionChars: 200,
} as const

export type ComfyUiWorkflowValidation =
  | { ok: true; workflow: Record<string, unknown>; placeholders: string[] }
  | { ok: false; code: 'invalid-json' | 'not-object' | 'empty' | 'unsupported-placeholder'; placeholder?: string }

/**
 * Validate an API-format ComfyUI workflow before it is stored or shared.
 * Unknown {{placeholders}} are rejected because silently leaving them in the
 * graph would send literal text to ComfyUI instead of a runtime value.
 */
export function validateComfyUiWorkflow(template: string): ComfyUiWorkflowValidation {
  const text = template.trim()
  if (text === '') return { ok: false, code: 'empty' }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, code: 'invalid-json' }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, code: 'not-object' }
  }
  const workflow = parsed as Record<string, unknown>
  if (Object.keys(workflow).length === 0) return { ok: false, code: 'empty' }
  const placeholders = new Set<string>()
  let unsupported: string | undefined
  const token = /\{\{\s*([^{}]*?)\s*\}\}/g
  const visit = (value: unknown): void => {
    if (typeof value === 'string') {
      for (const match of value.matchAll(token)) {
        const key = match[1]!.trim()
        if ((COMFYUI_WORKFLOW_PLACEHOLDERS as readonly string[]).includes(key)) {
          placeholders.add(key)
        } else if (unsupported === undefined) {
          unsupported = key
        }
      }
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item)
      return
    }
    if (value !== null && typeof value === 'object') {
      for (const item of Object.values(value as Record<string, unknown>)) visit(item)
    }
  }
  visit(workflow)
  if (unsupported !== undefined) return { ok: false, code: 'unsupported-placeholder', placeholder: unsupported }
  return { ok: true, workflow, placeholders: [...placeholders].sort() }
}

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

function comfyUiWorkflowValues(
  request: Pick<GenerateRequest, 'prompt' | 'size' | 'quality'>,
  model: string,
  options: ComfyUiWorkflowOptions,
): Record<ComfyUiWorkflowPlaceholder, string | number> {
  const size = comfyUiSize(request)
  const quality = request.quality.trim().toLowerCase()
  const steps = options.steps ?? (quality === '4k' || quality === '8k' ? 40 : quality === '2k' ? 32 : 25)
  const seed = options.seed ?? Math.floor(Math.random() * 1_000_000_000)
  return {
    model,
    prompt: request.prompt,
    negative: options.negativePrompt ?? COMFYUI_DEFAULT_NEGATIVE,
    width: size.width,
    height: size.height,
    seed,
    steps,
    cfg: options.cfg ?? 7,
    sampler: options.sampler ?? 'euler',
    scheduler: options.scheduler ?? 'normal',
    image: options.image ?? '',
    denoise: options.denoise ?? 0.65,
  }
}

/** Build a minimal txt2img workflow for ComfyUI's /prompt endpoint. */
export function buildComfyUiWorkflow(
  request: Pick<GenerateRequest, 'prompt' | 'size' | 'quality'>,
  model: string,
  options: ComfyUiWorkflowOptions = {},
): Record<string, unknown> {
  const values = comfyUiWorkflowValues(request, model, options)
  return {
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed: values.seed,
        steps: values.steps,
        cfg: values.cfg,
        sampler_name: values.sampler,
        scheduler: values.scheduler,
        denoise: 1,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0],
      },
    },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: values.width, height: values.height, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: values.prompt, clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: values.negative, clip: ['4', 1] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'dsh-imagegen' } },
  }
}

/** Build a minimal img2img workflow that encodes one uploaded reference image. */
export function buildComfyUiImg2ImgWorkflow(
  request: Pick<GenerateRequest, 'prompt' | 'size' | 'quality'>,
  model: string,
  options: ComfyUiWorkflowOptions = {},
): Record<string, unknown> {
  const values = comfyUiWorkflowValues(request, model, options)
  return {
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed: values.seed,
        steps: values.steps,
        cfg: values.cfg,
        sampler_name: values.sampler,
        scheduler: values.scheduler,
        denoise: values.denoise,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['11', 0],
      },
    },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: values.prompt, clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: values.negative, clip: ['4', 1] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'dsh-imagegen' } },
    '10': { class_type: 'LoadImage', inputs: { image: values.image } },
    '11': { class_type: 'VAEEncode', inputs: { pixels: ['10', 0], vae: ['4', 2] } },
  }
}

/**
 * Render a user-provided ComfyUI API-format workflow by replacing {{placeholder}}
 * tokens in string values. Exact numeric tokens stay numbers; values embedded
 * in longer strings are substituted as text. The workflow is used verbatim
 * when it contains no placeholders.
 */
export function renderComfyUiWorkflow(
  template: string,
  request: Pick<GenerateRequest, 'prompt' | 'size' | 'quality'>,
  model: string,
  options: ComfyUiWorkflowOptions = {},
): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(template)
  } catch {
    throw new Error('自定义工作流不是有效的 JSON')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('自定义工作流顶层必须是 JSON 对象')
  }
  const values = comfyUiWorkflowValues(request, model, options)
  const exact = /^\s*\{\{\s*([a-z]+)\s*\}\}\s*$/
  const embedded = /\{\{\s*(model|prompt|negative|width|height|seed|steps|cfg|sampler|scheduler|image|denoise)\s*\}\}/g
  const substitute = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const match = exact.exec(value)
      if (match !== null) {
        const key = match[1] as ComfyUiWorkflowPlaceholder
        if (Object.prototype.hasOwnProperty.call(values, key)) return values[key]
      }
      return value.replace(embedded, (_full, key: string) => String(values[key as ComfyUiWorkflowPlaceholder]))
    }
    if (Array.isArray(value)) return value.map(substitute)
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, substitute(item)]))
    }
    return value
  }
  return substitute(parsed) as Record<string, unknown>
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

function presetTemplate(workflow: Record<string, unknown>): string {
  return JSON.stringify(workflow, null, 2)
}

/**
 * Built-in API-format workflow templates for the settings editor. They are
 * ordinary JSON text the user can tweak before applying; an empty custom
 * workflow still uses the same base workflows directly in the engine.
 */
export const COMFYUI_WORKFLOW_PRESETS = [
  {
    id: 'txt2img',
    template: presetTemplate({
      '3': {
        class_type: 'KSampler',
        inputs: {
          seed: '{{seed}}', steps: '{{steps}}', cfg: '{{cfg}}', sampler_name: '{{sampler}}', scheduler: '{{scheduler}}',
          denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0],
        },
      },
      '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{model}}' } },
      '5': { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}', batch_size: 1 } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['4', 1] } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: '{{negative}}', clip: ['4', 1] } },
      '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
      '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'dsh-imagegen' } },
    }),
  },
  {
    id: 'img2img',
    template: presetTemplate({
      '3': {
        class_type: 'KSampler',
        inputs: {
          seed: '{{seed}}', steps: '{{steps}}', cfg: '{{cfg}}', sampler_name: '{{sampler}}', scheduler: '{{scheduler}}',
          denoise: '{{denoise}}', model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['11', 0],
        },
      },
      '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{model}}' } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['4', 1] } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: '{{negative}}', clip: ['4', 1] } },
      '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
      '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'dsh-imagegen' } },
      '10': { class_type: 'LoadImage', inputs: { image: '{{image}}' } },
      '11': { class_type: 'VAEEncode', inputs: { pixels: ['10', 0], vae: ['4', 2] } },
    }),
  },
  {
    id: 'upscale',
    template: presetTemplate({
      '3': {
        class_type: 'KSampler',
        inputs: {
          seed: '{{seed}}', steps: '{{steps}}', cfg: '{{cfg}}', sampler_name: '{{sampler}}', scheduler: '{{scheduler}}',
          denoise: 0.35, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['11', 0],
        },
      },
      '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{model}}' } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['4', 1] } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: '{{negative}}', clip: ['4', 1] } },
      '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
      '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'dsh-imagegen' } },
      '10': { class_type: 'LoadImage', inputs: { image: '{{image}}' } },
      '11': { class_type: 'VAEEncode', inputs: { pixels: ['10', 0], vae: ['4', 2] } },
    }),
  },
] as const
