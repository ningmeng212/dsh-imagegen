/** Agent-facing image-generation tools backed by the shared host queue. */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolResult, ToolResultView } from '@deepseek-ai/dsh-tools'
import type { AttachmentStore, ImageAttachmentRef, ImageMediaType } from '@deepseek-ai/dsh-attachment'
import type {} from '@deepseek-ai/dsh-attachment'
import type {} from '@deepseek-ai/dsh-tools'
import { describeModel, imageRatiosFor, normalizeNativeQualityTier } from './model-catalog.ts'
import { channelModelSupportsEdit, upstreamEditReferenceLimit } from './edit-reference-policy.ts'
import { ImageGenError } from './engine.ts'
import type { ImageGenerationRuntime, RuntimeChannel } from './generation-runtime.ts'
import { detectImageMime } from './image-format.ts'
import type { CanvasPresence } from './canvas-presence.ts'
import { resolveChannelProtocol, type CanvasAssetRef, type CanvasDocument, type CanvasNode, type CanvasSkillCatalog, type CanvasSkillDescriptor, type CanvasSkillRunRequest, type CanvasSkillTask, type GeneratedImage, type GenerationTask } from './protocol.ts'

export interface AgentImageToolConfig {
  enabled: boolean
  allowAgentImageGeneration: boolean
  channels: RuntimeChannel[]
  defaultChannelId: string
  defaultModel?: string
}

interface AgentImageRef {
  attachment_id: string
  media_type: string
  bytes: number
  width: number
  height: number
  name?: string
  /** Absolute host path when the attachment backend stores a real file. */
  path?: string
}

interface AgentTaskResult {
  task_id: string
  status: string
  message: string
  error?: string
  images: AgentImageRef[]
}

export interface AgentCanvasContext {
  presence?: CanvasPresence
  canvas?: {
    readAsset: (file: string) => Promise<{ data: Buffer; mime: string } | undefined>
  }
  /**
   * Vision/canvas-skill seams backed by the host SkillRunner. They are
   * optional so a host without a chat model still registers the generation
   * tools and reports an actionable error from the vision tools.
   */
  skills?: {
    reversePromptFromImages?: (request: {
      images: Array<{ mime: string; data: Buffer }>
      detail?: 'brief' | 'standard' | 'detailed'
      output?: 'follow' | 'zh' | 'en'
      instruction?: string
      language?: string
    }) => Promise<string>
    describeImages?: (request: {
      images: Array<{ mime: string; data: Buffer }>
      instruction?: string
      language?: string
    }) => Promise<string>
    list?: (language?: string) => Promise<CanvasSkillCatalog>
    run?: (request: CanvasSkillRunRequest) => Promise<CanvasSkillTask>
    task?: (id: string) => CanvasSkillTask | undefined
    cancel?: (id: string) => Promise<boolean>
  }
}

interface VisionImageInput {
  mime: string
  data: Buffer
}

interface CanvasNodeSummary {
  id: string
  type: CanvasNode['type']
  title: string
  x: number
  y: number
  width: number
  height: number
  selected: boolean
  asset?: Pick<CanvasAssetRef, 'assetId' | 'url' | 'mime' | 'width' | 'height' | 'kind' | 'name'>
  text?: string
  prompt?: string
  model?: string
}

interface CanvasStateResult {
  canvas_id: string
  title: string
  revision: number
  viewport: CanvasDocument['viewport']
  selected: CanvasNodeSummary[]
  nodes: CanvasNodeSummary[]
  message: string
}

interface CanvasViewResult {
  canvas_id: string
  title: string
  selected: CanvasNodeSummary[]
  images: AgentImageRef[]
  message: string
}

const imageRefSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    attachment_id: { type: 'string', required: true },
    media_type: { type: 'string', required: true },
    bytes: { type: 'integer', required: true },
    width: { type: 'integer', required: true },
    height: { type: 'integer', required: true },
    name: { type: 'string' },
    path: { type: 'string' },
  },
} as const

const taskResultSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    task_id: { type: 'string', required: true },
    status: { type: 'string', required: true },
    message: { type: 'string', required: true },
    error: { type: 'string' },
    images: { type: 'array', required: true, items: imageRefSchema },
  },
} as const

const canvasNodeSummarySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    type: { type: 'string', required: true },
    title: { type: 'string', required: true },
    x: { type: 'number', required: true },
    y: { type: 'number', required: true },
    width: { type: 'number', required: true },
    height: { type: 'number', required: true },
    selected: { type: 'boolean', required: true },
    asset: {
      type: 'object',
      additionalProperties: false,
      properties: {
        assetId: { type: 'string', required: true },
        url: { type: 'string', required: true },
        mime: { type: 'string', required: true },
        width: { type: 'number', required: true },
        height: { type: 'number', required: true },
        kind: { type: 'string' },
        name: { type: 'string' },
      },
    },
    text: { type: 'string' },
    prompt: { type: 'string' },
    model: { type: 'string' },
  },
} as const

const canvasViewportSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    x: { type: 'number', required: true },
    y: { type: 'number', required: true },
    k: { type: 'number', required: true },
  },
} as const

const canvasStateSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    canvas_id: { type: 'string', required: true },
    title: { type: 'string', required: true },
    revision: { type: 'integer', required: true },
    viewport: { ...canvasViewportSchema, required: true },
    selected: { type: 'array', required: true, items: canvasNodeSummarySchema },
    nodes: { type: 'array', required: true, items: canvasNodeSummarySchema },
    message: { type: 'string', required: true },
  },
} as const

const canvasViewSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    canvas_id: { type: 'string', required: true },
    title: { type: 'string', required: true },
    selected: { type: 'array', required: true, items: canvasNodeSummarySchema },
    images: { type: 'array', required: true, items: imageRefSchema },
    message: { type: 'string', required: true },
  },
} as const

const describeImageSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    description: { type: 'string', required: true },
    image_count: { type: 'integer', required: true },
    source: { type: 'string', required: true },
    message: { type: 'string', required: true },
  },
} as const

const reversePromptSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    prompt: { type: 'string', required: true },
    image_count: { type: 'integer', required: true },
    source: { type: 'string', required: true },
    detail: { type: 'string', required: true },
    output: { type: 'string', required: true },
    message: { type: 'string', required: true },
  },
} as const

const canvasSkillSummarySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true },
    name: { type: 'string', required: true },
    description: { type: 'string', required: true },
    tier: { type: 'string', required: true },
    accepts: { type: 'array', required: true, items: { type: 'string' } },
    output: { type: 'string', required: true },
    when_to_use: { type: 'string' },
    requires: { type: 'array', items: { type: 'string' } },
    cost_hint: { type: 'string' },
    params: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          label: { type: 'string', required: true },
          placeholder: { type: 'string' },
        },
      },
    },
  },
} as const

const canvasSkillsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    skills: { type: 'array', required: true, items: canvasSkillSummarySchema },
    agent_available: { type: 'boolean', required: true },
    registry_available: { type: 'boolean', required: true },
    message: { type: 'string', required: true },
  },
} as const

const canvasSkillRunSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    task_id: { type: 'string', required: true },
    status: { type: 'string', required: true },
    skill_id: { type: 'string', required: true },
    label: { type: 'string', required: true },
    output_text: { type: 'string' },
    node_count: { type: 'integer', required: true },
    connection_count: { type: 'integer', required: true },
    warnings: { type: 'array', required: true, items: { type: 'string' } },
    message: { type: 'string', required: true },
    error: { type: 'string' },
  },
} as const

/** Hard cap on images handed to one Agent vision call. */
const MAX_AGENT_VISION_IMAGES = 6

/** Text blocks rendered from one Agent vision tool result. */
function visionText(value: { description?: string; prompt?: string }): Array<{ type: 'text'; text: string }> {
  return [{ type: 'text', text: value.prompt ?? value.description ?? '' }]
}

/** Agent calls stay pending until the provider and history write settle. */
const AGENT_GENERATION_TIMEOUT_MS = 300_000
/** 8K renders take minutes at the provider; leave transfer time on top of the
 *  engine's 600 s request budget. */
const AGENT_GENERATION_8K_TIMEOUT_MS = 660_000
/** 4K gets its own wait budget above the engine's 360 s request budget. */
const AGENT_GENERATION_4K_TIMEOUT_MS = 420_000

/** Resolve the wait budget for one Agent generation call. */
function generationWaitTimeout(quality: string | undefined): number {
  const tier = (quality ?? '').trim().toLowerCase()
  if (tier === '8k') return AGENT_GENERATION_8K_TIMEOUT_MS
  if (tier === '4k') return AGENT_GENERATION_4K_TIMEOUT_MS
  return AGENT_GENERATION_TIMEOUT_MS
}

/** Subscription login and token refresh are checked by the runtime when the task runs. */
function hasChannelAuthentication(channel: RuntimeChannel): boolean {
  return channel.auth === 'subscription'
    ? channel.subscription !== undefined
    : channel.apiUrl.trim() !== ''
      && (channel.apiKey.trim() !== '' || resolveChannelProtocol(channel.apiUrl, channel.protocol) === 'sdwebui' || resolveChannelProtocol(channel.apiUrl, channel.protocol) === 'comfyui')
}

export function ensureAgentImageConfigured(config: AgentImageToolConfig, channel?: RuntimeChannel): void {
  if (!config.enabled) throw new ImageGenError('AI image generation is disabled. Open Settings → Image settings and enable it.', 'plugin-disabled')
  if (!config.allowAgentImageGeneration) throw new ImageGenError('Agent image generation is disabled in Settings → Image settings.', 'agent-generation-disabled')
  const usable = channel === undefined ? config.channels.some(hasChannelAuthentication) : hasChannelAuthentication(channel)
  if (!usable) throw new ImageGenError('Image credentials are not configured. Open Settings → Image settings and configure an API channel with a URL and API key, choose local SD WebUI (no key required), or choose a subscription provider.', 'image-api-not-configured')
}

/** Resolve a configured image alias and its owning channel. */
export function resolveAgentImageModel(config: AgentImageToolConfig, requested: unknown): { channel: RuntimeChannel; alias: string; upstream: string } {
  const entries = config.channels.flatMap(channel => channel.models.map(model => ({ channel, alias: model.alias, upstream: model.id })))
  if (entries.length === 0) {
    throw new ImageGenError('No image models are configured. Open Settings → Image settings and add a channel with at least one model.', 'no-models-configured')
  }
  const wanted = typeof requested === 'string' && requested.trim() !== ''
    ? requested.trim()
    : (typeof config.defaultModel === 'string' ? config.defaultModel.trim() : '')
  if (wanted === '') {
    if (entries.length === 1) return entries[0]!
    const options = config.channels.flatMap(channel => channel.models.map(model => `"${channel.name} · ${model.alias}"`)).join(', ')
    throw new ImageGenError(`Multiple image models are available — ask the user which channel and model to use, then call this tool again with that exact model name. Options: ${options}.`, 'model-choice-required')
  }
  const hosting = entries.filter(entry => entry.alias === wanted)
  if (hosting.length === 0) {
    const available = [...new Set(entries.map(entry => entry.alias))].join(', ')
    throw new ImageGenError(`Image model "${wanted}" is not configured in any channel. Choose one of: ${available}.`, 'image-model-not-configured')
  }
  const preferred = hosting.find(entry => entry.channel.id === config.defaultChannelId)
  return preferred ?? hosting[0]!
}

function findAgentImageTask(runtime: ImageGenerationRuntime, id: string): GenerationTask {
  const task = runtime.queue.list().find(candidate => candidate.id === id)
  if (task === undefined) throw new ImageGenError(`Image generation task ${id} was not found.`, 'task-not-found')
  return task
}

/** Wait for a queue task without sending anything through the chat model. */
export function waitForAgentImageTask(runtime: ImageGenerationRuntime, id: string, signal: AbortSignal | undefined, timeoutMs: number = AGENT_GENERATION_TIMEOUT_MS): Promise<GenerationTask> {
  return new Promise<GenerationTask>((resolveTask, rejectTask) => {
    let settled = false
    let dispose = (): void => {}
    let timer: ReturnType<typeof setTimeout> | undefined
    let abort = (): void => {}

    const cleanup = (): void => {
      dispose()
      if (timer !== undefined) clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    const resolve = (task: GenerationTask): void => {
      if (settled) return
      settled = true
      cleanup()
      resolveTask(task)
    }
    const reject = (error: unknown): void => {
      if (settled) return
      settled = true
      cleanup()
      rejectTask(error)
    }
    abort = (): void => {
      if (settled) return
      const reason = signal?.reason instanceof Error ? signal.reason : new Error('Image generation was cancelled.')
      settled = true
      cleanup()
      runtime.queue.cancel(id)
      rejectTask(reason)
    }
    const onChange = (updated: GenerationTask): void => {
      if (updated.id === id && isFinalTask(updated)) resolve(updated)
    }

    if (signal?.aborted === true) {
      abort()
      return
    }
    dispose = runtime.queue.subscribe(onChange)
    signal?.addEventListener('abort', abort, { once: true })
    timer = setTimeout(() => {
      if (settled) return
      const timeout = new ImageGenError(`Image generation task ${id} timed out after ${timeoutMs / 1000} seconds.`, 'generation-timeout')
      settled = true
      cleanup()
      runtime.queue.cancel(id)
      rejectTask(timeout)
    }, timeoutMs)
    let current: GenerationTask
    try {
      current = findAgentImageTask(runtime, id)
    } catch (error) {
      reject(error)
      return
    }
    if (isFinalTask(current)) resolve(current)
  })
}

/** Submit the same image-edit request used by the Agent tool. */
export async function submitAgentImageEdit(
  attachments: Pick<AttachmentStore, 'readImage'>,
  runtime: ImageGenerationRuntime,
  resolve: () => AgentImageToolConfig,
  input: { prompt: string; sourceImage: ImageAttachmentRef; signal?: AbortSignal },
): Promise<GenerationTask> {
  const config = resolve()
  ensureAgentImageConfigured(config)
  const defaultChannel = config.channels.find(channel => channel.id === config.defaultChannelId) ?? config.channels[0]
  const fallbackModel = defaultChannel?.models[0]?.alias ?? config.channels.flatMap(channel => channel.models)[0]?.alias ?? ''
  let picked = resolveAgentImageModel(config, config.defaultModel?.trim() || fallbackModel)
  if (!channelModelSupportsEdit(picked.upstream, picked.channel)) {
    const editable = config.channels.flatMap(channel => channel.models.map(model => ({ channel, alias: model.alias, upstream: model.id })))
      .find(candidate => channelModelSupportsEdit(candidate.upstream, candidate.channel) && hasChannelAuthentication(candidate.channel))
    if (!editable) throw new ImageGenError('No configured model supports image editing.', 'edit-model-unavailable')
    picked = editable
  }
  ensureAgentImageConfigured(config, picked.channel)
  const reference = await attachments.readImage(input.sourceImage, input.signal)
  const task = runtime.queue.submit({
    mode: 'edit',
    model: picked.alias,
    upstream: picked.upstream,
    channelId: picked.channel.id,
    channel: picked.channel.name,
    prompt: input.prompt.trim(),
    size: imageRatiosFor(picked.upstream).reduce((best, ratio) => {
      const distance = (value: string): number => { const [w, h] = value.split(':').map(Number); return Math.abs(Math.log(w! / h!) - Math.log(input.sourceImage.width / input.sourceImage.height)) }
      return distance(ratio) < distance(best) ? ratio : best
    }),
    quality: describeModel(picked.upstream).qualityTiers[0]?.toLowerCase() ?? 'auto',
    n: 1,
    detail: '',
    image: imageDataUrl(reference),
    ...reference.ref.name === undefined ? {} : { refName: reference.ref.name },
  })
  return waitForAgentImageTask(runtime, task.id, input.signal)
}

function acceptedMediaType(value: string): value is ImageMediaType {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp' || value === 'image/gif'
}

function hostPathOf(ctx: Context, ref: ImageAttachmentRef): string | undefined {
  try {
    return ctx.attachments.imageHostPath?.(ref)
  } catch {
    return undefined
  }
}

function projectRef(ref: ImageAttachmentRef, path?: string): AgentImageRef {
  return {
    attachment_id: String(ref.attachmentId),
    media_type: ref.mediaType,
    bytes: ref.bytes,
    width: ref.width,
    height: ref.height,
    ...ref.name === undefined ? {} : { name: ref.name },
    ...path === undefined ? {} : { path },
  }
}

function restoreRef(value: AgentImageRef): ImageAttachmentRef {
  if (!acceptedMediaType(value.media_type)) throw new ImageGenError('source_image.media_type is not a supported image type', 'bad-reference-image')
  if (!Number.isInteger(value.bytes) || value.bytes < 1 || !Number.isInteger(value.width) || value.width < 1 || !Number.isInteger(value.height) || value.height < 1) {
    throw new ImageGenError('source_image metadata is invalid', 'bad-reference-image')
  }
  return {
    attachmentId: value.attachment_id as ImageAttachmentRef['attachmentId'],
    mediaType: value.media_type,
    bytes: value.bytes,
    width: value.width,
    height: value.height,
    ...value.name === undefined ? {} : { name: value.name },
  }
}

function imageDataUrl(image: { data: Uint8Array; ref: ImageAttachmentRef }): string {
  return `data:${image.ref.mediaType};base64,${Buffer.from(image.data).toString('base64')}`
}

function renderTaskResult(value: AgentTaskResult): Array<{ type: 'text'; text: string }> {
  // Generated images are presentation output, not model input. Keeping the
  // model-facing result textual lets image generation work with text-only
  // conversation models while preserving the attachment references needed by
  // edit_image.
  return [{ type: 'text', text: JSON.stringify(value) }]
}

/** The UI-only projection that keeps generated images beside the tool call. */
function imagePresentationMeta(value: AgentTaskResult): { images: Array<Record<string, string | number>> } {
  return {
    images: value.images.map(image => {
      const ref: Record<string, string | number> = {
        attachment_id: image.attachment_id,
        media_type: image.media_type,
        bytes: image.bytes,
        width: image.width,
        height: image.height,
      }
      if (image.name !== undefined) ref.name = image.name
      if (image.path !== undefined) ref.path = image.path
      return ref
    }),
  }
}

function imageBlocksFromMeta(meta: unknown): Array<{ type: 'image'; attachment: ImageAttachmentRef }> {
  if (typeof meta !== 'object' || meta === null || Array.isArray(meta)) return []
  const images = (meta as { images?: unknown }).images
  if (!Array.isArray(images)) return []
  return images.flatMap((value): Array<{ type: 'image'; attachment: ImageAttachmentRef }> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
    const raw = value as Record<string, unknown>
    if (typeof raw.attachment_id !== 'string'
      || typeof raw.media_type !== 'string'
      || typeof raw.bytes !== 'number'
      || typeof raw.width !== 'number'
      || typeof raw.height !== 'number') return []
    try {
      return [{ type: 'image', attachment: restoreRef({
        attachment_id: raw.attachment_id,
        media_type: raw.media_type,
        bytes: raw.bytes,
        width: raw.width,
        height: raw.height,
        ...typeof raw.name === 'string' ? { name: raw.name } : {},
      }) }]
    } catch {
      return []
    }
  })
}

/** Rehydrate image attachments for the host-computed tool result view only. */
function presentImageResult(_args: unknown, result: ToolResult): ToolResultView | undefined {
  const content = result.isError ? [] : imageBlocksFromMeta(result.meta)
  return content.length === 0 ? undefined : { card: 'generic', content }
}

function canvasNodeSummary(node: CanvasNode, selectedIds: ReadonlySet<string>): CanvasNodeSummary {
  const asset = node.metadata?.asset
  const text = node.metadata?.text?.trim() ?? ''
  return {
    id: node.id,
    type: node.type,
    title: node.title,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    selected: selectedIds.has(node.id),
    ...asset === undefined ? {} : {
      asset: {
        assetId: asset.assetId,
        url: asset.url,
        mime: asset.mime,
        width: asset.width,
        height: asset.height,
        ...asset.kind === undefined ? {} : { kind: asset.kind },
        ...asset.name === undefined ? {} : { name: asset.name },
      },
    },
    ...text === '' ? {} : { text: text.slice(0, 800) },
    ...node.metadata?.prompt === undefined ? {} : { prompt: node.metadata.prompt.slice(0, 800) },
    ...node.metadata?.model === undefined ? {} : { model: node.metadata.model },
  }
}

/** Resolve the latest browser mirror, or explain how to make it available. */
function requireCanvasPresence(context: AgentCanvasContext) {
  const snapshot = context.presence?.read()
  if (snapshot === null || snapshot === undefined) {
    throw new ImageGenError('The canvas is not open in the DSH window. Open the infinite canvas, select a node, and try again.', 'canvas-not-open')
  }
  return snapshot
}

function canvasSelectionNodes(snapshot: ReturnType<typeof requireCanvasPresence>): CanvasNode[] {
  const selected = new Set(snapshot.selectedIds)
  return snapshot.document.nodes.filter(node => selected.has(node.id))
}

function imageAssetOf(node: CanvasNode): CanvasAssetRef | undefined {
  const asset = node.metadata?.asset
  return asset !== undefined && asset.kind !== 'file' && asset.mime.startsWith('image/') ? asset : undefined
}

async function canvasAssetAttachment(
  ctx: Context,
  canvasContext: AgentCanvasContext,
  asset: CanvasAssetRef,
): Promise<ImageAttachmentRef> {
  if (canvasContext.canvas === undefined) throw new ImageGenError('Canvas assets are unavailable on this host.', 'canvas-unavailable')
  const found = await canvasContext.canvas.readAsset(asset.assetId)
  if (found === undefined) throw new ImageGenError(`Canvas asset ${asset.assetId} no longer exists.`, 'canvas-asset-missing')
  return await ctx.attachments.saveImage({
    data: found.data,
    mediaType: found.mime as ImageMediaType,
    name: asset.name ?? `canvas-${asset.assetId}`,
  })
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Resolve up to six image inputs from Agent references or the open canvas. */
async function collectVisionImages(
  ctx: Context,
  canvasContext: AgentCanvasContext,
  options: { images?: AgentImageRef[]; source?: string },
  signal: AbortSignal | undefined,
): Promise<{ images: VisionImageInput[]; source: 'images' | 'canvas_selection' }> {
  const refs = options.images ?? []
  const wantsSelection = options.source === 'canvas_selection'
  if (options.source !== undefined && options.source !== '' && !wantsSelection) {
    throw new ImageGenError('source only accepts "canvas_selection". Omit it when passing images.', 'image-source-invalid')
  }
  if (wantsSelection && refs.length > 0) {
    throw new ImageGenError('Pass images or set source to "canvas_selection", not both.', 'image-source-ambiguous')
  }
  if (wantsSelection) {
    const snapshot = requireCanvasPresence(canvasContext)
    const imageNodes = canvasSelectionNodes(snapshot).filter(node => imageAssetOf(node) !== undefined)
    if (imageNodes.length === 0) {
      throw new ImageGenError('No image node is selected on the canvas. Select one to six image nodes and try again.', 'canvas-selection-empty')
    }
    if (imageNodes.length > MAX_AGENT_VISION_IMAGES) {
      throw new ImageGenError(`Select at most ${MAX_AGENT_VISION_IMAGES} image nodes, or pass fewer references in images.`, 'vision-too-many-images')
    }
    if (canvasContext.canvas === undefined) throw new ImageGenError('Canvas assets are unavailable on this host.', 'canvas-unavailable')
    const images: VisionImageInput[] = []
    for (const node of imageNodes) {
      const asset = imageAssetOf(node)!
      const found = await canvasContext.canvas.readAsset(asset.assetId)
      if (found === undefined) throw new ImageGenError(`Canvas asset ${asset.assetId} no longer exists.`, 'canvas-asset-missing')
      images.push({ mime: found.mime, data: found.data })
    }
    return { images, source: 'canvas_selection' }
  }
  if (refs.length === 0) {
    throw new ImageGenError('Pass one to six image references in images, or set source to "canvas_selection".', 'image-source-missing')
  }
  if (refs.length > MAX_AGENT_VISION_IMAGES) {
    throw new ImageGenError(`At most ${MAX_AGENT_VISION_IMAGES} images are accepted per call.`, 'vision-too-many-images')
  }
  const resolved = await Promise.all(refs.map(ref => ctx.attachments.readImage(restoreRef(ref), signal)))
  const images: VisionImageInput[] = resolved.map(item => {
    if (!item.ref.mediaType.startsWith('image/')) {
      throw new ImageGenError('Every image reference must point to an image attachment.', 'image-not-image')
    }
    return { mime: item.ref.mediaType, data: Buffer.from(item.data) }
  })
  return { images, source: 'images' }
}

function parseSkillParams(value: unknown): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ImageGenError('params must be a JSON object of string values, such as {"style":"formal"}.', 'invalid-skill-params')
  }
  const params: Record<string, string> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item !== 'string' && typeof item !== 'number' && typeof item !== 'boolean') {
      throw new ImageGenError(`Skill parameter "${key}" must be a string, number, or boolean.`, 'invalid-skill-params')
    }
    params[key] = String(item)
  }
  return params
}

async function waitForCanvasSkillTask(
  skills: NonNullable<AgentCanvasContext['skills']>,
  id: string,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<CanvasSkillTask> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (signal?.aborted) {
      await skills.cancel?.(id).catch(() => false)
      throw new ImageGenError('Canvas skill run was cancelled.', 'cancelled')
    }
    const task = skills.task?.(id)
    if (task === undefined) throw new ImageGenError(`Canvas skill task ${id} was not found.`, 'skill-task-not-found')
    if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') return task
    if (Date.now() >= deadline) {
      await skills.cancel?.(id).catch(() => false)
      throw new ImageGenError('Timed out waiting for the canvas skill to finish. The run was cancelled.', 'skill-timeout')
    }
    await new Promise<void>(resolve => setTimeout(resolve, 400))
  }
}

/** Concatenate text drafts a skill returned, without echoing binary nodes. */
function canvasSkillOutputText(task: CanvasSkillTask): string | undefined {
  const texts = (task.output?.nodes ?? [])
    .map(node => typeof node.metadata?.text === 'string' ? node.metadata.text.trim() : '')
    .filter(text => text !== '')
  return texts.length === 0 ? undefined : texts.join('\n\n')
}

function canvasSkillSummary(skill: CanvasSkillDescriptor) {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    tier: skill.tier,
    accepts: [...skill.accepts],
    output: skill.output,
    ...skill.whenToUse === undefined ? {} : { when_to_use: skill.whenToUse },
    ...skill.requires === undefined ? {} : { requires: [...skill.requires] },
    ...skill.costHint === undefined ? {} : { cost_hint: skill.costHint },
    ...skill.params === undefined ? {} : {
      params: skill.params.map(param => ({
        id: param.id,
        label: param.label,
        ...param.placeholder === undefined ? {} : { placeholder: param.placeholder },
      })),
    },
  }
}

/** Register the global Agent tools and unregister them with the plugin lifecycle. */
export function registerAgentImageTools(
  ctx: Context,
  runtime: ImageGenerationRuntime,
  resolve: () => AgentImageToolConfig,
  canvasContext: AgentCanvasContext = {},
): () => void {
  const attachmentRefs = new Map<string, Promise<AgentImageRef[]>>()
  const ensureConfigured = (): void => { ensureAgentImageConfigured(resolve()) }
  const resolveModel = (requested: unknown): { channel: RuntimeChannel; alias: string; upstream: string } => {
    const config = resolve()
    ensureAgentImageConfigured(config)
    const picked = resolveAgentImageModel(config, requested)
    ensureAgentImageConfigured(config, picked.channel)
    return picked
  }
  const materializeTaskImages = (task: GenerationTask): Promise<AgentImageRef[]> => {
    if (task.status !== 'completed') return Promise.resolve([])
    const existing = attachmentRefs.get(task.id)
    if (existing !== undefined) return existing
    const pending = ctx.attachments.saveImages((task.result?.images ?? []).map((image, index) => toSaveImage(image, task.id, index)))
      .then(refs => refs.map(ref => projectRef(ref, hostPathOf(ctx, ref))))
    attachmentRefs.set(task.id, pending)
    void pending.catch(() => {
      if (attachmentRefs.get(task.id) === pending) attachmentRefs.delete(task.id)
    })
    return pending
  }
  const taskResult = async (task: GenerationTask): Promise<AgentTaskResult> => {
    const images = await materializeTaskImages(task)
    return {
      task_id: task.id,
      status: task.status,
      message: task.status === 'completed'
        ? `Generation completed. The images are shown beside this tool call and can be reused as source_image in edit_image.${task.result?.partialError === undefined ? '' : ` ${task.result.partialError}`}`
        : task.status === 'failed'
          ? 'Generation failed.'
          : task.status === 'cancelled'
            ? 'Generation was cancelled.'
            : 'Generation is still running. Query the task again when you need its current status.',
      ...task.error === undefined ? {} : { error: task.error },
      images,
    }
  }
  const findTask = (id: string): GenerationTask => findAgentImageTask(runtime, id)
  const waitForTask = (id: string, signal: AbortSignal | undefined, timeoutMs?: number): Promise<GenerationTask> => waitForAgentImageTask(runtime, id, signal, timeoutMs)
  const disposers = [
    ctx.tools.register(defineTool({
      name: 'generate_image',
      description: 'Generate an image. By default this tool call stays pending until the task reaches a final state; completed images are shown beside this tool call, while the model receives their attachment references, without creating a user message. Set wait_for_completion to false for background mode, then use get_image_generation_task explicitly. Only use models configured for this plugin; omit model to use the configured default image model (or the first model when none is configured).',
      parameters: {
        prompt: { type: 'string', required: true, description: 'Detailed image-generation prompt.' },
        model: { type: 'string', description: 'One of the configured image models. Defaults to the configured default image model, or the first model when none is configured.' },
        size: { type: 'string', description: 'Aspect ratio such as 1:1, 16:9, 9:16, or auto.' },
        quality: { type: 'string', description: 'auto, 1k, 2k, 4k, or 8k. 8K requires a model that supports it (Nano Banana 3) and can take several minutes on a Gemini-native channel.' },
        quality_tier: { type: 'string', description: 'Upstream-native quality tier for models that expose one (gpt-image-2.6-sunburst: auto, low, medium, high, xhigh, max). Separate from quality, which selects the clarity/output size.' },
        count: { type: 'integer', description: 'Number of images, 1 to 4. Defaults to 1.' },
        detail: { type: 'string', description: 'Optional provider detail value, for example standard or high.' },
        wait_for_completion: { type: 'boolean', description: 'Wait for images and return them in this tool result. Defaults to true; set false for background mode.' },
      },
      output: {
        schema: taskResultSchema,
        render: (_args, value) => renderTaskResult(value),
        presentationMeta: (_args, value) => imagePresentationMeta(value),
      },
      presentResult: presentImageResult,
      async execute(args, exec) {
        const picked = resolveModel(args.model)
        const task = runtime.queue.submit({
          mode: 'text',
          model: picked.alias,
          upstream: picked.upstream,
          channelId: picked.channel.id,
          channel: picked.channel.name,
          prompt: args.prompt.trim(),
          size: args.size ?? 'auto',
          quality: args.quality ?? 'auto',
          ...(args.quality_tier === undefined ? {} : { qualityTier: normalizeNativeQualityTier(args.quality_tier) }),
          n: Math.min(4, Math.max(1, args.count ?? 1)),
          detail: args.detail ?? '',
          toolOverrides: [
            ...(['size', 'quality', 'detail'] as const).filter(key => args[key] !== undefined),
            ...(args.quality_tier === undefined ? [] : ['qualityTier' as const]),
          ],
        })
        return taskResult(args.wait_for_completion === false ? task : await waitForTask(task.id, exec.signal, generationWaitTimeout(args.quality)))
      },
    })),
    ctx.tools.register(defineTool({
      name: 'edit_image',
      description: 'Edit an image. By default this tool call stays pending until the task reaches a final state; completed images are shown beside this tool call, while the model receives their attachment references, without creating a user message. Set wait_for_completion to false for background mode, then use get_image_generation_task explicitly. source_image must be an image reference returned by a completed generation or get_image_generation_task; pass that entire object unchanged. Alternatively set source to "canvas_selection" to use the image node the user selected on the infinite canvas. reference_images adds up to thirteen more references for models that accept several; Nano Banana 3 accepts 14 references total on Gemini-native or Images channels (Chat Completions caps at 10), while narrower channels reject requests over their supported limit. Only configured image models are allowed; omit model to use the configured default image model (or the first model when none is configured).',
      parameters: {
        prompt: { type: 'string', required: true, description: 'How to transform the source image.' },
        source_image: { ...imageRefSchema, description: 'Image reference returned by get_image_generation_task. Required unless source is "canvas_selection".' },
        source: { type: 'string', description: 'Set to "canvas_selection" to edit the first image node currently selected on the infinite canvas.' },
        reference_images: {
          type: 'array',
          items: imageRefSchema,
          description: 'Up to thirteen additional reference images (product shots, style references, extra angles). Only use multiple references if the selected channel supports them; Nano Banana 3 accepts 14 total on Gemini-native/Images channels and 10 on Chat Completions.',
        },
        model: { type: 'string', description: 'One of the configured image models. Defaults to the configured default image model, or the first model when none is configured.' },
        size: { type: 'string', description: 'Aspect ratio such as 1:1, 16:9, 9:16, or auto.' },
        quality: { type: 'string', description: 'auto, 1k, 2k, 4k, or 8k. 8K requires a model that supports it (Nano Banana 3) and can take several minutes on a Gemini-native channel.' },
        quality_tier: { type: 'string', description: 'Upstream-native quality tier for models that expose one (gpt-image-2.6-sunburst: auto, low, medium, high, xhigh, max). Separate from quality, which selects the clarity/output size.' },
        count: { type: 'integer', description: 'Number of images, 1 to 4. Defaults to 1.' },
        detail: { type: 'string', description: 'Optional provider detail value.' },
        wait_for_completion: { type: 'boolean', description: 'Wait for images and return them in this tool result. Defaults to true; set false for background mode.' },
      },
      output: {
        schema: taskResultSchema,
        render: (_args, value) => renderTaskResult(value),
        presentationMeta: (_args, value) => imagePresentationMeta(value),
      },
      presentResult: presentImageResult,
      async execute(args, exec) {
        const picked = resolveModel(args.model)
        let sourceRef: ImageAttachmentRef
        if (args.source === 'canvas_selection') {
          const snapshot = requireCanvasPresence(canvasContext)
          const node = canvasSelectionNodes(snapshot).find(candidate => imageAssetOf(candidate) !== undefined)
          if (node === undefined) throw new ImageGenError('No image node is selected on the canvas. Select one image node and try again.', 'canvas-selection-empty')
          sourceRef = await canvasAssetAttachment(ctx, canvasContext, imageAssetOf(node)!)
        } else if (args.source_image !== undefined) {
          sourceRef = restoreRef(args.source_image)
        } else {
          throw new ImageGenError('source_image is required unless source is "canvas_selection".', 'source-image-missing')
        }
        const referenceLimit = upstreamEditReferenceLimit(picked.upstream, picked.channel)
        if ((args.reference_images?.length ?? 0) + 1 > referenceLimit) {
          throw new ImageGenError(`当前渠道和模型最多支持 ${referenceLimit} 张参考图（含原图）`, 'edit-too-many-references')
        }
        // Read every reference before submitting: a missing attachment must fail
        // the call, not the task the provider has already been billed for.
        const [reference, ...extra] = await Promise.all([
          ctx.attachments.readImage(sourceRef, exec.signal),
          ...(args.reference_images ?? [])
            .map(item => ctx.attachments.readImage(restoreRef(item), exec.signal)),
        ])
        const task = runtime.queue.submit({
          mode: 'edit',
          model: picked.alias,
          upstream: picked.upstream,
          channelId: picked.channel.id,
          channel: picked.channel.name,
          prompt: args.prompt.trim(),
          size: args.size ?? 'auto',
          quality: args.quality ?? 'auto',
          ...(args.quality_tier === undefined ? {} : { qualityTier: normalizeNativeQualityTier(args.quality_tier) }),
          n: Math.min(4, Math.max(1, args.count ?? 1)),
          detail: args.detail ?? '',
          toolOverrides: [
            ...(['size', 'quality', 'detail'] as const).filter(key => args[key] !== undefined),
            ...(args.quality_tier === undefined ? [] : ['qualityTier' as const]),
          ],
          image: imageDataUrl(reference!),
          ...extra.length === 0 ? {} : { images: extra.map(image => imageDataUrl(image)) },
          ...reference!.ref.name === undefined ? {} : { refName: reference!.ref.name },
        })
        return taskResult(args.wait_for_completion === false ? task : await waitForTask(task.id, exec.signal, generationWaitTimeout(args.quality)))
      },
    })),
    ctx.tools.register(defineTool({
      name: 'canvas_state',
      description: 'Read the currently open infinite canvas: its title, viewport, all nodes (id/type/position/size) and which nodes the user has selected. Use this before acting on a canvas selection so you do not have to ask the user to describe what they selected.',
      parameters: {},
      output: {
        schema: canvasStateSchema,
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute() {
        const snapshot = requireCanvasPresence(canvasContext)
        const selected = new Set(snapshot.selectedIds)
        const nodes = snapshot.document.nodes.map(node => canvasNodeSummary(node, selected))
        const selectedNodes = nodes.filter(node => node.selected)
        return {
          canvas_id: snapshot.document.id,
          title: snapshot.document.title,
          revision: snapshot.document.revision,
          viewport: snapshot.document.viewport,
          selected: selectedNodes,
          nodes,
          message: selectedNodes.length === 0
            ? 'No canvas node is selected. Ask the user to select an image node first.'
            : `The user has ${selectedNodes.length} canvas node(s) selected.`,
        } satisfies CanvasStateResult
      },
    })),
    ctx.tools.register(defineTool({
      name: 'view_canvas',
      description: 'Show the images of the currently selected canvas image node(s) beside this tool call. Use it when the user says “this selected image” and you need to see its pixels. If the selection contains no image node, the result says so instead of guessing.',
      parameters: {},
      output: {
        schema: canvasViewSchema,
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
        presentationMeta: (_args, value) => ({ images: value.images }),
      },
      presentResult: presentImageResult,
      async execute() {
        const snapshot = requireCanvasPresence(canvasContext)
        const selected = canvasSelectionNodes(snapshot)
        const imageNodes = selected.filter(node => imageAssetOf(node) !== undefined)
        const images = await Promise.all(imageNodes.map(node => canvasAssetAttachment(ctx, canvasContext, imageAssetOf(node)!)))
        return {
          canvas_id: snapshot.document.id,
          title: snapshot.document.title,
          selected: selected.map(node => canvasNodeSummary(node, new Set(snapshot.selectedIds))),
          images: images.map(ref => projectRef(ref, hostPathOf(ctx, ref))),
          message: images.length === 0
            ? 'The current selection contains no image node. Ask the user to select an image node first.'
            : `Showing ${images.length} selected canvas image(s).`,
        } satisfies CanvasViewResult
      },
    })),
    ctx.tools.register(defineTool({
      name: 'get_image_generation_task',
      description: 'Check an image-generation task status. Completed tasks return image references; their images are shown beside this tool call and the references can be passed to edit_image. Generation tools normally wait for completion, so use this for explicit recovery or status checks.',
      parameters: { task_id: { type: 'string', required: true, description: 'Task id returned by generate_image or edit_image.' } },
      output: {
        schema: taskResultSchema,
        render: (_args, value) => renderTaskResult(value),
        presentationMeta: (_args, value) => imagePresentationMeta(value),
      },
      presentResult: presentImageResult,
      async execute(args) {
        ensureConfigured()
        return taskResult(findTask(args.task_id))
      },
    })),
    ctx.tools.register(defineTool({
      name: 'cancel_image_generation_task',
      description: 'Cancel a queued or running image generation task.',
      parameters: { task_id: { type: 'string', required: true, description: 'Task id returned by generate_image or edit_image.' } },
      output: {
        schema: taskResultSchema,
        render: (_args, value) => renderTaskResult(value),
        presentationMeta: (_args, value) => imagePresentationMeta(value),
      },
      presentResult: presentImageResult,
      async execute(args) {
        ensureConfigured()
        const task = runtime.queue.cancel(args.task_id)
        if (task === undefined) throw new ImageGenError(`Image generation task ${args.task_id} was not found.`, 'task-not-found')
        return taskResult(task)
      },
    })),
    ctx.tools.register(defineTool({
      name: 'describe_image',
      description: 'Describe one or more images concretely with the configured vision chat model. Pass image references returned by a completed generation, get_image_generation_task, or view_canvas; each reference must be passed unchanged. Alternatively set source to "canvas_selection" to describe the image node(s) the user selected on the infinite canvas. Returns a text description; it does not modify the canvas or generate images.',
      parameters: {
        images: {
          type: 'array',
          items: imageRefSchema,
          description: 'One to six image references returned by a completed image tool call. Do not combine with source.',
        },
        source: {
          type: 'string',
          description: 'Set to "canvas_selection" to use the image node(s) currently selected on the infinite canvas. Do not combine with images.',
        },
        focus: { type: 'string', description: 'Optional extra focus, for example composition, colors, visible text, or defects.' },
        language: { type: 'string', description: 'Language for the description: zh or en. Defaults to the plugin language.' },
      },
      output: {
        schema: describeImageSchema,
        render: (_args, value) => visionText(value),
      },
      async execute(args, exec) {
        if (!resolve().enabled) throw new ImageGenError('AI image generation is disabled. Open Settings → Image settings and enable it.', 'plugin-disabled')
        const skills = canvasContext.skills
        if (skills?.describeImages === undefined) {
          throw new ImageGenError('Vision chat is not available on this host. Open Settings → Image settings and configure a prompt model.', 'vision-unavailable')
        }
        const { images, source } = await collectVisionImages(ctx, canvasContext, { images: args.images, source: args.source }, exec.signal)
        let description: string
        try {
          description = await skills.describeImages({ images, instruction: args.focus, language: args.language })
        } catch (error) {
          throw new ImageGenError(errorMessage(error), 'vision-failed')
        }
        return {
          description,
          image_count: images.length,
          source,
          message: `Described ${images.length} image(s) from ${source === 'canvas_selection' ? 'the selected canvas image node(s)' : 'the supplied image references'}.`,
        }
      },
    })),
    ctx.tools.register(defineTool({
      name: 'reverse_prompt',
      description: 'Reverse-engineer a reusable image-generation prompt from one or more images with the configured vision chat model. Use this when the user wants to recreate, restyle, or understand an existing picture. Pass image references returned by completed image tools, or set source to "canvas_selection" for the image node(s) selected on the infinite canvas. Returns a prompt string; it does not modify the canvas or generate images.',
      parameters: {
        images: {
          type: 'array',
          items: imageRefSchema,
          description: 'One to six image references returned by a completed image tool call. Do not combine with source.',
        },
        source: {
          type: 'string',
          description: 'Set to "canvas_selection" to use the image node(s) currently selected on the infinite canvas. Do not combine with images.',
        },
        detail: { type: 'string', description: 'Brief, standard, or detailed. Defaults to standard.' },
        output: { type: 'string', description: 'Prompt language: follow, zh, or en. Defaults to follow (the plugin language).' },
        instruction: { type: 'string', description: 'Optional focus or constraints for the reverse-engineered prompt.' },
        language: { type: 'string', description: 'UI language for errors and defaults: zh or en. Defaults to the plugin language.' },
      },
      output: {
        schema: reversePromptSchema,
        render: (_args, value) => visionText(value),
      },
      async execute(args, exec) {
        if (!resolve().enabled) throw new ImageGenError('AI image generation is disabled. Open Settings → Image settings and enable it.', 'plugin-disabled')
        const skills = canvasContext.skills
        if (skills?.reversePromptFromImages === undefined) {
          throw new ImageGenError('Vision chat is not available on this host. Open Settings → Image settings and configure a prompt model.', 'vision-unavailable')
        }
        const { images, source } = await collectVisionImages(ctx, canvasContext, { images: args.images, source: args.source }, exec.signal)
        const detail = args.detail === 'brief' || args.detail === 'detailed' ? args.detail : 'standard'
        const output = args.output === 'zh' || args.output === 'en' ? args.output : 'follow'
        let prompt: string
        try {
          prompt = await skills.reversePromptFromImages({
            images,
            detail,
            output,
            instruction: args.instruction,
            language: args.language,
          })
        } catch (error) {
          throw new ImageGenError(errorMessage(error), 'vision-failed')
        }
        return {
          prompt,
          image_count: images.length,
          source,
          detail,
          output,
          message: `Wrote a ${detail} prompt in ${output === 'follow' ? 'the UI language' : output === 'zh' ? 'Chinese' : 'English'} from ${images.length} image(s).`,
        }
      },
    })),
    ctx.tools.register(defineTool({
      name: 'list_canvas_skills',
      description: 'List the canvas skills available on the infinite canvas (built-in skills such as describe, reverse prompt, polish, translate as well as installed host skills). Returns each skill id, accepted node types, output kind, tier, cost hint, and parameter hints. Call this before run_canvas_skill so you use a valid skill_id and params.',
      parameters: {
        language: { type: 'string', description: 'Optional UI language: zh or en. Defaults to the plugin language.' },
      },
      output: {
        schema: canvasSkillsSchema,
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(args) {
        if (!resolve().enabled) throw new ImageGenError('AI image generation is disabled. Open Settings → Image settings and enable it.', 'plugin-disabled')
        const skills = canvasContext.skills
        if (skills?.list === undefined) {
          throw new ImageGenError('Canvas skills are not available on this host.', 'canvas-skills-unavailable')
        }
        let catalog: CanvasSkillCatalog
        try {
          catalog = await skills.list(args.language)
        } catch (error) {
          throw new ImageGenError(errorMessage(error), 'canvas-skills-list-failed')
        }
        return {
          skills: catalog.skills.map(canvasSkillSummary),
          agent_available: catalog.agentAvailable,
          registry_available: catalog.registryAvailable,
          message: `Found ${catalog.skills.length} canvas skill(s).${catalog.reason === undefined || catalog.reason === '' ? '' : ` ${catalog.reason}`}`,
        }
      },
    })),
    ctx.tools.register(defineTool({
      name: 'run_canvas_skill',
      description: 'Run a canvas skill on nodes of an open infinite canvas and wait for its result. The host runner produces drafts and returns text results here in output_text; it does NOT write drafts into the open canvas, because the browser is the only canvas writer. If the user wants the output inserted into the canvas, relay the result or ask them to run the same skill from the canvas picker. Use list_canvas_skills first to discover skill ids, params, and accepted node types.',
      parameters: {
        canvas_id: { type: 'string', description: 'Canvas id to run on. Defaults to the currently open canvas.' },
        node_ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Node ids to feed the skill. Defaults to the currently selected canvas nodes.',
        },
        skill_id: { type: 'string', required: true, description: 'Skill id returned by list_canvas_skills.' },
        instruction: { type: 'string', description: 'Optional free-form instruction (for custom polish, extra requirements, and similar).' },
        params: { type: 'json', description: 'Optional skill parameters object, for example {"style":"formal"} or {"detail":"detailed"}.' },
        language: { type: 'string', description: 'Optional UI language: zh or en. Defaults to the plugin language.' },
      },
      output: {
        schema: canvasSkillRunSchema,
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      timeoutMs: 640_000,
      async execute(args, exec) {
        if (!resolve().enabled) throw new ImageGenError('AI image generation is disabled. Open Settings → Image settings and enable it.', 'plugin-disabled')
        const skills = canvasContext.skills
        if (skills?.run === undefined || skills.list === undefined || skills.task === undefined) {
          throw new ImageGenError('Canvas skills are not available on this host.', 'canvas-skills-unavailable')
        }
        let canvasId = (args.canvas_id ?? '').trim()
        let nodeIds = (args.node_ids ?? []).map(id => id.trim()).filter(id => id !== '')
        if (canvasId === '' || nodeIds.length === 0) {
          const snapshot = requireCanvasPresence(canvasContext)
          if (canvasId === '') canvasId = snapshot.document.id
          if (nodeIds.length === 0) nodeIds = [...snapshot.selectedIds]
          if (nodeIds.length === 0) {
            throw new ImageGenError('No canvas node is selected. Select one or more nodes on the canvas, or pass node_ids explicitly.', 'canvas-selection-empty')
          }
        }
        const params = parseSkillParams(args.params)
        const instruction = (args.instruction ?? '').trim()
        const request: CanvasSkillRunRequest = {
          canvasId,
          skillId: args.skill_id.trim(),
          nodeIds,
          ...instruction === '' ? {} : { instruction },
          ...params === undefined || Object.keys(params).length === 0 ? {} : { params },
          ...args.language === undefined || args.language === '' ? {} : { language: args.language },
        }
        let task: CanvasSkillTask
        try {
          task = await skills.run(request)
        } catch (error) {
          throw new ImageGenError(errorMessage(error), 'canvas-skill-run-failed')
        }
        if (task.status === 'queued' || task.status === 'running') {
          task = await waitForCanvasSkillTask(skills, task.id, exec.signal, 600_000)
        }
        const outputText = canvasSkillOutputText(task)
        const message = task.status === 'completed'
          ? `Canvas skill completed. ${outputText === undefined ? 'It returned no text draft (it may output image/file nodes).' : 'The text result is in output_text.'} The open canvas was not modified because the browser is the only canvas writer. If the user wants the result inserted into the canvas, ask them to run the skill from the canvas picker.`
          : task.status === 'failed'
            ? `Canvas skill failed${task.error === undefined || task.error === '' ? '.' : `: ${task.error}`} The open canvas was not modified.`
            : task.status === 'cancelled'
              ? 'Canvas skill was cancelled. The open canvas was not modified.'
              : 'Canvas skill is still running.'
        return {
          task_id: task.id,
          status: task.status,
          skill_id: task.skillId,
          label: task.label,
          ...outputText === undefined ? {} : { output_text: outputText },
          node_count: task.output?.nodes.length ?? 0,
          connection_count: task.output?.connections.length ?? 0,
          warnings: task.output?.warnings ?? [],
          ...task.error === undefined || task.error === '' ? {} : { error: task.error },
          message,
        }
      },
    })),
  ]
  return () => {
    for (const dispose of disposers) dispose()
  }
}

function isFinalTask(task: GenerationTask): boolean {
  return task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled'
}

export function toSaveImage(image: GeneratedImage, taskId: string, index: number): { data: Uint8Array; mediaType: ImageMediaType; name: string } {
  const data = Buffer.from(image.b64, 'base64')
  const declaredMediaType = acceptedMediaType(image.mime) ? image.mime : 'image/png'
  const mediaType = detectImageMime(data) ?? declaredMediaType
  return {
    data,
    mediaType,
    name: `imagegen-${taskId}-${index + 1}.${mediaType === 'image/jpeg' ? 'jpg' : mediaType.slice('image/'.length)}`,
  }
}
