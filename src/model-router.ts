/**
 * Host-side smart model routing: pick a connected image model that can honor
 * the request's concrete requirements.
 *
 * This is deliberately pure and deterministic. A candidate must pass every
 * hard capability filter (edit support, reference budget, mask support, aspect
 * ratio, prompt limit, 8K clarity and a requested native quality tier) before
 * scoring. Among the survivors the configured default channel wins, then the
 * configured catalog order. That makes routing predictable and avoids sending
 * a request to a channel only to fail inside the engine.
 */
import { describeModel, imageRatiosFor, nativeQualityTiersFor, normalizeNativeQualityTier, promptCharLimit } from './model-catalog.ts'
import { channelModelSupportsEdit, upstreamEditReferenceLimit } from './edit-reference-policy.ts'
import { resolveChannelProtocol, type ChannelConfig, type GenerateRequest } from './protocol.ts'

/** A channel as the host sees it (with its resolved key). */
export interface RouteChannel extends ChannelConfig {
  apiKey?: string
}

export interface RouteView {
  channels: readonly RouteChannel[]
  defaultChannelId: string
}

export interface RoutedImageModel {
  channelId: string
  channel: string
  model: string
  upstream: string
}

export type ImageRouteResult =
  | { ok: true; route: RoutedImageModel; considered: number }
  | { ok: false; code: 'no-channels' | 'no-compatible-model'; message: string; considered: number }

/** Whether a channel has enough credentials/configuration to attempt a call. */
export function routeChannelConnected(channel: RouteChannel): boolean {
  if (channel.auth === 'subscription') return channel.subscription !== undefined
  if (channel.apiUrl.trim() === '') return false
  if (resolveChannelProtocol(channel.apiUrl, channel.protocol) === 'sdwebui' || resolveChannelProtocol(channel.apiUrl, channel.protocol) === 'comfyui') return true
  return typeof channel.apiKey === 'string' && channel.apiKey.trim() !== ''
}

/** Mask edits are implemented only by the native `/images/edits` adapter. */
function supportsMask(channel: RouteChannel): boolean {
  if (channel.auth === 'subscription') return false
  const protocol = resolveChannelProtocol(channel.apiUrl, channel.protocol)
  return protocol === 'images' && channel.editViaGenerations !== true
}

function requestReferences(request: GenerateRequest): number {
  if (request.mode !== 'edit') return 0
  return (request.image === undefined || request.image === '' ? 0 : 1) + (request.images?.length ?? 0)
}

/** Hard capability checks for one candidate model. */
export function routeModelFits(channel: RouteChannel, upstream: string, request: GenerateRequest): boolean {
  const references = requestReferences(request)
  if (request.mode === 'edit') {
    if (!channelModelSupportsEdit(upstream, channel)) return false
    if (references > upstreamEditReferenceLimit(upstream, channel)) return false
  }
  if (request.mask !== undefined && !supportsMask(channel)) return false
  if (request.size !== '' && request.size !== 'auto' && !imageRatiosFor(upstream).includes(request.size)) return false
  const promptLimit = promptCharLimit(upstream)
  if (promptLimit !== null && request.prompt.length >= promptLimit) return false
  if (request.quality === '8k' && !describeModel(upstream).qualityTiers.includes('8K')) return false
  const requestedTier = request.qualityTier === undefined || request.qualityTier === ''
    ? 'auto'
    : normalizeNativeQualityTier(request.qualityTier)
  if (requestedTier !== 'auto' && !nativeQualityTiersFor(upstream).includes(requestedTier)) return false
  return true
}

/** Resolve a smart-routed request into one concrete channel + model. */
export function routeImageModel(view: RouteView, request: GenerateRequest): ImageRouteResult {
  if (view.channels.length === 0) {
    return { ok: false, code: 'no-channels', message: '尚未配置任何渠道：请先打开「设置 → 生图配置」添加渠道并填写 API 地址与密钥', considered: 0 }
  }
  const explicitChannel = request.channelId !== undefined && request.channelId !== ''
  let considered = 0
  let best: { route: RoutedImageModel; score: number } | undefined
  for (const channel of view.channels) {
    if (explicitChannel && channel.id !== request.channelId) continue
    if (!routeChannelConnected(channel)) continue
    for (const mapping of channel.models) {
      considered += 1
      if (!routeModelFits(channel, mapping.id, request)) continue
      const score = channel.id === view.defaultChannelId ? 1 : 0
      if (best === undefined || score > best.score) {
        best = {
          score,
          route: { channelId: channel.id, channel: channel.name, model: mapping.alias, upstream: mapping.id },
        }
      }
    }
  }
  if (best === undefined) {
    return {
      ok: false,
      code: 'no-compatible-model',
      message: considered === 0
        ? '没有已连接的可用生图模型：请先在「设置 → 生图配置」中为渠道填写 API 地址与密钥'
        : '没有符合当前要求的已连接模型：请调整尺寸、清晰度、质量档位、参考图数量或关闭智能路由',
      considered,
    }
  }
  return { ok: true, route: best.route, considered }
}
