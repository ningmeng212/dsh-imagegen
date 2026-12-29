/**
 * Outbound generation webhooks.
 *
 * The body is JSON and never contains image bytes. When a secret is
 * configured, the exact serialized body is signed with HMAC-SHA256 and sent
 * as `X-ImageGen-Signature: sha256=<hex>` so receivers can verify it without
 * relying on TLS alone.
 */

import { createHmac, randomUUID } from 'node:crypto'
import type { GenerateRequest, GenerateResult } from './protocol.ts'

export type GenerationWebhookEvent = 'generation.completed' | 'generation.failed' | 'webhook.test'

export interface GenerationWebhookPayload {
  event: GenerationWebhookEvent
  /** Unique delivery id; repeated deliveries for one event keep this id. */
  id: string
  createdAt: number
  status: 'completed' | 'failed' | 'test'
  taskId?: string
  model?: string
  prompt?: string
  mode?: string
  size?: string
  quality?: string
  count?: number
  durationMs?: number
  error?: string
}

export interface WebhookDeliveryResult {
  ok: boolean
  status?: number
  error?: string
}

export interface WebhookDeliveryOptions {
  url: string
  secret?: string
  payload: GenerationWebhookPayload
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

/** Sign the exact UTF-8 bytes that will be sent as the request body. */
export function signWebhookBody(body: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`
}

/** Build a compact, serializable payload from one generation outcome. */
export function buildGenerationWebhookPayload(
  event: Exclude<GenerationWebhookEvent, 'webhook.test'>,
  request: Pick<GenerateRequest, 'model' | 'prompt' | 'mode' | 'size' | 'quality'>,
  options: { taskId?: string; result?: GenerateResult; error?: string; now?: number; id?: string } = {},
): GenerationWebhookPayload {
  return {
    event,
    id: options.id ?? randomUUID(),
    createdAt: options.now ?? Date.now(),
    status: event === 'generation.completed' ? 'completed' : 'failed',
    ...(options.taskId === undefined ? {} : { taskId: options.taskId }),
    model: request.model,
    // Keep a bounded prompt preview: receivers can look up the rest in their
    // own client, while a prompt can be several KB of pasted reference text.
    prompt: request.prompt.slice(0, 1000),
    mode: request.mode,
    size: request.size,
    quality: request.quality,
    ...(options.result?.images === undefined ? {} : { count: options.result.images.length }),
    ...(options.result?.images?.[0]?.durationMs === undefined ? {} : { durationMs: options.result.images[0]!.durationMs }),
    ...(options.error === undefined ? {} : { error: options.error.slice(0, 500) }),
  }
}

/** Build the payload sent by the settings "test webhook" button. */
export function buildWebhookTestPayload(now = Date.now()): GenerationWebhookPayload {
  return {
    event: 'webhook.test',
    id: randomUUID(),
    createdAt: now,
    status: 'test',
    model: 'test',
    prompt: 'dsh-imagegen webhook connectivity test',
  }
}

/** POST one JSON payload. Never throws; callers can fire and forget. */
export async function deliverWebhook(options: WebhookDeliveryOptions): Promise<WebhookDeliveryResult> {
  const url = options.url.trim()
  if (url === '') return { ok: false, error: 'webhook url is empty' }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, error: 'webhook url must be http or https' }
  } catch {
    return { ok: false, error: 'webhook url is invalid' }
  }
  const body = JSON.stringify(options.payload)
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': 'dsh-imagegen-webhook/1',
    'x-imagegen-event': options.payload.event,
    'x-imagegen-delivery': options.payload.id,
  }
  const secret = options.secret?.trim() ?? ''
  if (secret !== '') headers['x-imagegen-signature'] = signWebhookBody(body, secret)
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 10_000)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, { method: 'POST', headers, body, signal: controller.signal })
    if (!response.ok) return { ok: false, status: response.status, error: `webhook returned HTTP ${response.status}` }
    return { ok: true, status: response.status }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? (error.name === 'AbortError' ? 'webhook timed out' : error.message) : String(error) }
  } finally {
    clearTimeout(timer)
  }
}
