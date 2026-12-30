/**
 * Shared host-side generation runtime. Both the browser routes and Agent tools
 * submit to this one queue so persisted history and cancellation semantics stay
 * identical regardless of where a request originated.
 *
 * Requests carry a channel id (host-filled by the route/tool resolution); the
 * runtime picks that channel's upstream credentials, otherwise the default
 * channel, and records a channel snapshot on the history entry so usage
 * counters and filters survive channel deletion.
 */

import { createHash, randomUUID } from 'node:crypto'
import { generateImage, ImageGenError, validateEditReferences, type UpstreamConfig } from './engine.ts'
import { detectImageMime } from './image-format.ts'
import { SUBSCRIPTION_EDIT_REFERENCE_LIMIT } from './edit-reference-policy.ts'
import { imageDimensions } from './image-dimensions.ts'
import { vendorOf, type SubscriptionManager, type SubscriptionReferenceImage } from './subscription/manager.ts'
import { appendHistory, findCachedGeneration } from './history-store.ts'
import { ApiKeyPool, parseApiKeys } from './api-key-pool.ts'
import { GenerationTaskQueue, MAX_TERMINAL_RESULT_BYTES, type GenerationTaskPersistence } from './task-queue.ts'
import { buildGenerationWebhookPayload, deliverWebhook } from './webhook.ts'
import type { ChannelConfig, GeneratedImage, GenerateRequest, GenerateResult, HistoryEntry, HistoryEntryInput, PromptVersionInput, SubscriptionProvider } from './protocol.ts'

/** A channel with its resolved API key (the settings doc holds the key
 *  separately so redacted reads never expose it). */
export interface RuntimeChannel extends ChannelConfig {
  apiKey: string
}

/** The resolved channels view the runtime picks upstream credentials from. */
export interface ChannelsView {
  channels: RuntimeChannel[]
  defaultChannelId: string
  /** Budget for downloading one result image, in milliseconds (user setting). */
  downloadTimeoutMs?: number
  /** Host-wide generation concurrency (1–8, default 4). */
  queueConcurrency?: number
  /** Reuse a saved generation with identical inputs instead of calling the upstream again. */
  cacheEnabled?: boolean
  /** Outbound completion webhook (configured in settings). */
  webhookEnabled?: boolean
  webhookUrl?: string
  webhookSecret?: string
}

export interface HistorySink {
  append(entry: HistoryEntryInput): Promise<HistoryEntry[]>
}

/** Optional host sink that remembers the prompt each generation used. */
export interface PromptSink {
  record(input: PromptVersionInput): Promise<unknown>
}

export class ImageGenerationRuntime {
  readonly queue: GenerationTaskQueue
  /** In-memory key rotation/cooldown state shared by every task on this host. */
  readonly keyPool = new ApiKeyPool()

  constructor(
    private readonly resolve: () => ChannelsView,
    private readonly history: HistorySink = { append: appendHistory },
    private readonly subscriptions?: SubscriptionManager,
    private readonly prompts?: PromptSink,
    taskPersistence?: GenerationTaskPersistence,
  ) {
    // Every task runs in parallel up to this small host-wide limit; a
    // four-model comparison fits within it in a single wave.
    this.queue = new GenerationTaskQueue(
      (request, signal, taskId) => this.run(request, signal, taskId),
      4,
      MAX_TERMINAL_RESULT_BYTES,
      taskPersistence,
    )
  }

  async run(request: GenerateRequest, signal?: AbortSignal, taskId?: string): Promise<GenerateResult> {
    try {
      const result = await this.runOnce(request, signal)
      this.notifyWebhook('generation.completed', request, taskId, result)
      return result
    } catch (error) {
      if (signal?.aborted !== true) this.notifyWebhook('generation.failed', request, taskId, undefined, error)
      throw error
    }
  }

  private async runOnce(request: GenerateRequest, signal?: AbortSignal): Promise<GenerateResult> {
    const view = this.resolve()
    if (view.queueConcurrency !== undefined) this.queue.setConcurrency(view.queueConcurrency)
    const channel = view.channels.find(candidate => candidate.id === request.channelId)
      ?? view.channels.find(candidate => candidate.id === view.defaultChannelId)
      ?? view.channels[0]
    if (channel === undefined) {
      throw new ImageGenError('尚未配置任何渠道：请先打开「设置 → 生图配置」添加渠道并填写 API 地址与密钥', 'no-channels')
    }
    if (request.prompt.trim() !== '') {
      try { await this.prompts?.record({ text: request.prompt, model: request.model, mode: request.mode }) } catch { /* prompt history is best-effort */ }
    }
    const started = performance.now()
    const createdAt = Date.now()
    const cacheKey = view.cacheEnabled === true ? generationCacheKey(request, channel) : undefined
    let cachedFrom: string | undefined
    let generated: { images: GeneratedImage[] } | undefined
    if (cacheKey !== undefined && request.noCache !== true) {
      const cached = await findCachedGeneration(cacheKey)
      if (cached !== undefined) {
        cachedFrom = cached.id
        generated = {
          images: cached.images.map(image => ({
            ...image,
            cached: true,
            cachedFrom: cached.id,
            durationMs: 0,
            model: request.model,
            channelId: channel.id,
            channel: channel.name,
            upstream: request.upstream ?? request.model,
          })),
        }
      }
    }
    if (generated === undefined) {
      generated = channel.auth === 'subscription' && channel.subscription !== undefined
        ? { images: await this.generateSubscription(channel.subscription, request, signal) }
        : await this.generateWithKeyPool(channel, request, view, signal)
    }
    const durationMs = cachedFrom === undefined ? Math.max(0, Math.round(performance.now() - started)) : 0
    const result: GenerateResult = {
      ...generated,
      images: generated.images.map(image => ({
        ...image,
        durationMs: cachedFrom === undefined ? durationMs : 0,
        ...imageDimensions(Buffer.from(image.b64, 'base64')),
        model: request.model,
        channelId: channel.id,
        channel: channel.name,
        upstream: request.upstream ?? request.model,
        ...image.cached === true ? { cached: true } : {},
        ...image.cachedFrom === undefined ? {} : { cachedFrom: image.cachedFrom },
      })),
    }
    const historyId = randomUUID()
    result.images = result.images.map((image, index) => ({ ...image, historyId, historyImageIndex: index }))
    try {
      const history = await this.history.append({
        id: historyId,
        createdAt,
        mode: request.mode,
        model: request.model,
        prompt: request.prompt,
        size: request.size,
        quality: request.quality,
        ...request.qualityTier === undefined ? {} : { qualityTier: request.qualityTier },
        detail: request.detail,
        n: request.n,
        images: result.images,
        ...(cacheKey === undefined ? {} : { cacheKey }),
        ...(request.mode === 'edit' ? {
          parentId: request.parentId,
          parentImageIndex: request.parentImageIndex,
          refs: [request.image, ...(request.images ?? [])].flatMap(url => {
            const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/u.exec(url ?? '')
            return match ? [{ mime: match[1]!, b64: match[2]! }] : []
          }),
        } : {}),
        ...request.categoryId === undefined ? {} : { categoryId: request.categoryId },
        ...request.refName === undefined ? {} : { refName: request.refName },
        ...request.channelId === undefined ? {} : { channelId: request.channelId },
        ...request.channel === undefined ? {} : { channel: request.channel },
        ...request.comparisonId === undefined ? {} : { comparisonId: request.comparisonId },
        ...request.comparisonModels === undefined ? {} : { comparisonModels: request.comparisonModels },
        ...request.workflow === undefined ? {} : { workflow: request.workflow },
        ...request.projectId === undefined ? {} : { projectId: request.projectId },
        ...request.projectName === undefined ? {} : { projectName: request.projectName },
        ...request.slotKey === undefined ? {} : { slotKey: request.slotKey },
        ...request.slotLabel === undefined ? {} : { slotLabel: request.slotLabel },
        ...request.canvas === undefined ? {} : { canvas: request.canvas },
      })
      return { ...result, history }
    } catch (error) {
      return { ...result, historyError: error instanceof Error ? error.message : String(error) }
    }
  }

  /** Call the selected channel, rotating a multi-key pool on key/transient errors. */
  private async generateWithKeyPool(channel: RuntimeChannel, request: GenerateRequest, view: ChannelsView, signal?: AbortSignal): Promise<GenerateResult> {
    const keys = parseApiKeys(channel.apiKey)
    const upstreamFor = (apiKey: string, retryMaxAttempts?: number): UpstreamConfig => ({
      apiUrl: channel.apiUrl,
      apiKey,
      apiUrlFull: channel.apiUrlFull,
      editViaGenerations: channel.editViaGenerations,
      protocol: channel.protocol,
      preset: channel.preset,
      channelName: channel.name,
      extraBody: channel.extraBody,
      comfyWorkflow: channel.comfyWorkflow,
      ...channel.watermark === false ? { watermark: false } : {},
      ...channel.promptExtend === false ? { promptExtend: false } : {},
      ...view.downloadTimeoutMs === undefined ? {} : { downloadTimeoutMs: view.downloadTimeoutMs },
      ...retryMaxAttempts === undefined ? {} : { retryMaxAttempts },
    })
    if (keys.length <= 1) {
      return await generateImage(upstreamFor(keys[0] ?? channel.apiKey), request, { signal })
    }
    const ordered = this.keyPool.order(channel.id, channel.apiKey)
    let lastError: unknown
    for (const key of ordered) {
      if (signal?.aborted === true) throw signal.reason instanceof Error ? signal.reason : new ImageGenError('任务已取消', 'cancelled')
      try {
        return await generateImage(upstreamFor(key, 1), request, { signal })
      } catch (error) {
        lastError = error
        const status = error instanceof ImageGenError ? error.status : undefined
        this.keyPool.reportFailure(channel.id, key, status)
        if (!shouldTryNextKey(error)) throw error
      }
    }
    if (lastError instanceof ImageGenError) {
      throw new ImageGenError(`${lastError.message}（已尝试 ${ordered.length} 个 API Key）`, lastError.code, lastError.status)
    }
    throw lastError instanceof Error ? lastError : new ImageGenError('上游请求失败', 'generate-failed')
  }

  /** Generate images through one logged-in subscription account. */
  private async generateSubscription(provider: SubscriptionProvider, request: GenerateRequest, signal?: AbortSignal): Promise<GeneratedImage[]> {
    if (request.mask !== undefined) throw new ImageGenError('订阅渠道暂不支持原生遮罩，请选择支持 images/edits 遮罩的 API 渠道', 'mask-unsupported')
    if (this.subscriptions === undefined) {
      throw new ImageGenError('当前部署未挂载 DSH Credentials，订阅账号不可用', 'subscription-unavailable')
    }
    if (request.mode === 'edit') validateEditReferences(request, SUBSCRIPTION_EDIT_REFERENCE_LIMIT)
    const references = request.mode === 'edit' ? subscriptionReferences(request) : []
    const count = Math.max(1, Math.min(4, Math.trunc(request.n) || 1))
    const batches = await Promise.all(Array.from({ length: count }, async () => await this.subscriptions!.generate({
      vendor: vendorOf(provider),
      prompt: request.prompt,
      size: request.size,
      quality: request.quality,
      ...(references.length > 0 ? { referenceImages: references } : {}),
      ...(signal === undefined ? {} : { signal }),
    })))
    return batches.flatMap(batch => batch.flatMap(row => {
      const bytes = Buffer.from(row.b64_json, 'base64')
      const mime = detectImageMime(bytes)
      if (mime === undefined) throw new ImageGenError('订阅图像返回了无法识别的图片格式', 'subscription-invalid-image')
      return [{ b64: row.b64_json, mime, ...row.revisedPrompt === undefined ? {} : { revisedPrompt: row.revisedPrompt } }]
    }))
  }

  /** Fire-and-forget completion/failure notification; settings are re-read so
   *  editing the webhook in the card takes effect without reloading the plugin. */
  private notifyWebhook(
    event: 'generation.completed' | 'generation.failed',
    request: GenerateRequest,
    taskId: string | undefined,
    result?: GenerateResult,
    error?: unknown,
  ): void {
    let view: ChannelsView
    try { view = this.resolve() } catch { return }
    if (view.webhookEnabled !== true) return
    const url = typeof view.webhookUrl === 'string' ? view.webhookUrl.trim() : ''
    if (url === '') return
    const payload = buildGenerationWebhookPayload(event, request, {
      ...(taskId === undefined ? {} : { taskId }),
      ...(result === undefined ? {} : { result }),
      ...(error === undefined ? {} : { error: error instanceof Error ? error.message : String(error) }),
    })
    void deliverWebhook({ url, secret: view.webhookSecret, payload }).catch(() => {})
  }
}

/** Whether a failure may be specific to one API key and worth trying another. */
function shouldTryNextKey(error: unknown): boolean {
  if (!(error instanceof ImageGenError)) return false
  if (error.code === 'upstream-unreachable') return true
  return error.status !== undefined && (error.status === 401 || error.status === 402 || error.status === 403 || error.status === 429
    || error.status === 408 || error.status === 500 || error.status === 502 || error.status === 503 || error.status === 504
    || error.status === 520 || error.status === 521 || error.status === 522 || error.status === 523 || error.status === 524)
}

/** Hash every input that changes what the upstream would draw. */
export function generationCacheKey(request: GenerateRequest, channel: RuntimeChannel): string {
  const digest = (value: string | undefined): string => value === undefined || value === ''
    ? ''
    : createHash('sha256').update(value).digest('hex')
  const payload = {
    v: 1,
    mode: request.mode,
    model: request.model,
    upstream: request.upstream ?? request.model,
    prompt: request.prompt,
    size: request.size,
    quality: request.quality,
    ...(request.qualityTier === undefined ? {} : { qualityTier: request.qualityTier }),
    detail: request.detail,
    n: request.n,
    toolOverrides: request.toolOverrides ?? [],
    image: digest(request.image),
    images: (request.images ?? []).map(image => digest(image)),
    mask: digest(request.mask),
    channel: {
      apiUrl: channel.apiUrl,
      apiUrlFull: channel.apiUrlFull === true,
      editViaGenerations: channel.editViaGenerations === true,
      protocol: channel.protocol ?? 'auto',
      preset: channel.preset ?? '',
      extraBody: channel.extraBody ?? {},
      ...(channel.comfyWorkflow === undefined || channel.comfyWorkflow === '' ? {} : { comfyWorkflow: channel.comfyWorkflow }),
      watermark: channel.watermark !== false,
      promptExtend: channel.promptExtend !== false,
    },
    auth: channel.auth ?? 'api-key',
    subscription: channel.subscription ?? '',
  }
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

/** Decode the request's data-URL references into subscription wire images. */
function subscriptionReferences(request: GenerateRequest): SubscriptionReferenceImage[] {
  const references = [request.image, ...(request.images ?? [])]
    .filter((value): value is string => typeof value === 'string' && value !== '')
  return references.map(value => {
      const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.*)$/su.exec(value)
      if (match === null || match[1] === undefined || match[2] === undefined) {
        throw new ImageGenError('订阅图生图收到无法解码的参考图片', 'subscription-invalid-reference')
      }
      return { data: Buffer.from(match[2], 'base64'), mediaType: match[1] }
    })
}
