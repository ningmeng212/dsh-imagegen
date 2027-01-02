/**
 * Minimal read/execute MCP server over the gateway's existing JSON-RPC path.
 * The transport is stateless Streamable HTTP (POST JSON-RPC, JSON responses);
 * authentication is handled by the route before this module is called.
 */

import {
  GATEWAY_CLARITY_TIERS,
  GATEWAY_QUALITY_TIERS,
  GATEWAY_SIZES,
  parseGatewayImageRequest,
} from './api-gateway.ts'
import type { GenerateRequest, GenerateResult } from './protocol.ts'

const MCP_PROTOCOL_VERSION = '2025-03-26'
const PIXEL_SIZES = ['1024x1024', '1536x1024', '1024x1536', '1792x1024', '1024x1792', '2048x2048'] as const
const MCP_ENTRY_MIN_LIMIT = 1
const MCP_ENTRY_MAX_LIMIT = 50
const MCP_OCR_SUMMARY_MAX = 240

/** The fields an MCP read tool needs from a stored history or gallery entry. */
export interface McpEntrySource {
  id: string
  createdAt: number
  mode: string
  model: string
  prompt: string
  title?: string
  images: readonly unknown[]
  tags?: readonly string[]
  folderId?: string
  ocrText?: string
}

/** Compact metadata returned by the MCP read tools (never image bytes). */
export interface McpEntrySummary {
  id: string
  createdAt: number
  mode: string
  model: string
  prompt: string
  title?: string
  images: number
  tags?: string[]
  folderId?: string
  ocrText?: string
}

export interface McpContext {
  version: string
  modelIds: () => string[]
  generate: (request: GenerateRequest) => Promise<Pick<GenerateResult, 'images'> & { model?: string }>
  /** Optional stored entries for the MCP history/gallery tools. */
  listHistory?: () => Promise<readonly McpEntrySource[]>
  listGallery?: () => Promise<readonly McpEntrySource[]>
}

/** Pick summarizing/filtering options for the MCP entry read tools. */
export interface McpEntrySelectOptions {
  query?: string
  tag?: string
  limit?: number
}

function clampEntryLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback
  return Math.min(MCP_ENTRY_MAX_LIMIT, Math.max(MCP_ENTRY_MIN_LIMIT, Math.floor(limit)))
}

function summarizeEntry(entry: McpEntrySource): McpEntrySummary {
  const ocr = entry.ocrText?.trim() ?? ''
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    mode: entry.mode,
    model: entry.model,
    prompt: entry.prompt,
    ...entry.title === undefined ? {} : { title: entry.title },
    images: entry.images.length,
    ...entry.tags === undefined || entry.tags.length === 0 ? {} : { tags: [...entry.tags] },
    ...entry.folderId === undefined ? {} : { folderId: entry.folderId },
    ...ocr === '' ? {} : { ocrText: ocr.length > MCP_OCR_SUMMARY_MAX ? `${ocr.slice(0, MCP_OCR_SUMMARY_MAX)}…` : ocr },
  }
}

/** Filter and summarize stored entries for the MCP read tools (newest first). */
export function selectMcpEntries(
  entries: readonly McpEntrySource[],
  options: McpEntrySelectOptions = {},
  fallbackLimit = 10,
): McpEntrySummary[] {
  const query = options.query?.trim().toLowerCase() ?? ''
  const tag = options.tag?.trim().toLowerCase() ?? ''
  return entries
    .filter(entry => {
      if (tag !== '' && !(entry.tags ?? []).some(value => value.toLowerCase() === tag)) return false
      if (query === '') return true
      const haystack = [entry.prompt, entry.title ?? '', entry.model, ...(entry.tags ?? []), entry.ocrText ?? '']
      return haystack.some(value => value.toLowerCase().includes(query))
    })
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, clampEntryLimit(options.limit, fallbackLimit))
    .map(summarizeEntry)
}

export interface McpReply {
  status: number
  body?: Record<string, unknown>
}

interface McpRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isRequestId(value: unknown): value is string | number | null {
  return value === null || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
}

function rpcError(id: string | number | null | undefined, code: number, message: string): McpReply {
  return {
    status: 200,
    body: { jsonrpc: '2.0', id: id ?? null, error: { code, message } },
  }
}

function rpcResult(id: string | number | null, result: unknown): McpReply {
  return { status: 200, body: { jsonrpc: '2.0', id, result } }
}

function textContent(text: string): { type: 'text'; text: string } {
  return { type: 'text', text }
}

function toolDefinitions(): Array<Record<string, unknown>> {
  return [
    {
      name: 'generate_image',
      description: 'Generate an image with the local dsh-imagegen channels using an OpenAI-compatible request.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Image prompt.' },
          model: { type: 'string', description: 'Configured model alias; omit for the default model.' },
          size: {
            type: 'string',
            description: 'Aspect ratio or supported OpenAI pixel size.',
            enum: [...GATEWAY_SIZES, ...PIXEL_SIZES],
          },
          quality: {
            type: 'string',
            description: 'Image quality/clarity.',
            enum: ['auto', ...GATEWAY_QUALITY_TIERS.filter(value => value !== 'auto'), ...GATEWAY_CLARITY_TIERS, 'standard', 'hd'],
          },
          quality_tier: {
            type: 'string',
            description: 'Explicit native quality tier (gpt-image-2.6-sunburst only).',
            enum: [...GATEWAY_QUALITY_TIERS],
          },
          n: { type: 'integer', minimum: 1, maximum: 4, description: 'Number of images.' },
          detail: { type: 'string', enum: ['', 'standard', 'high'], description: 'Model detail hint.' },
        },
        required: ['prompt'],
        additionalProperties: false,
      },
    },
    {
      name: 'list_models',
      description: 'List configured image model aliases available through this gateway.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'list_history',
      description: 'List recent local image generation history (metadata only, newest first).',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional text matched against prompt, title, model, tags or OCR text.' },
          limit: { type: 'integer', minimum: MCP_ENTRY_MIN_LIMIT, maximum: MCP_ENTRY_MAX_LIMIT, description: 'Maximum entries to return (default 10).' },
        },
        additionalProperties: false,
      },
    },
    {
      name: 'search_gallery',
      description: 'Search local gallery entries by text, tag or OCR text (metadata only, newest first).',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional text matched against prompt, title, model, tags or OCR text.' },
          tag: { type: 'string', description: 'Optional exact tag filter (case-insensitive).' },
          limit: { type: 'integer', minimum: MCP_ENTRY_MIN_LIMIT, maximum: MCP_ENTRY_MAX_LIMIT, description: 'Maximum entries to return (default 20).' },
        },
        additionalProperties: false,
      },
    },
  ]
}

/**
 * Convert one JSON-RPC MCP request into an HTTP response. Notifications return
 * status 202 without a body. JSON-RPC protocol errors are returned as status
 * 200 error objects; malformed HTTP JSON is handled by the route as -32700.
 */
export async function handleMcpRequest(raw: unknown, context: McpContext): Promise<McpReply> {
  if (!isRecord(raw) || raw.jsonrpc !== '2.0' || typeof raw.method !== 'string') {
    return rpcError(undefined, -32600, 'Invalid Request')
  }
  const request = raw as unknown as McpRequest
  const hasId = Object.prototype.hasOwnProperty.call(raw, 'id')
  if (hasId && !isRequestId(request.id)) {
    return rpcError(undefined, -32600, 'Invalid Request: invalid id')
  }
  if (!hasId) {
    // MCP notifications (notifications/initialized, notifications/cancelled)
    // need no response body.
    return { status: 202 }
  }
  const id = request.id ?? null

  switch (request.method) {
    case 'initialize': {
      const params = isRecord(request.params) ? request.params : {}
      const requested = typeof params.protocolVersion === 'string' && params.protocolVersion.trim() !== ''
        ? params.protocolVersion.trim()
        : MCP_PROTOCOL_VERSION
      return rpcResult(id, {
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'dsh-imagegen', version: context.version },
        instructions: 'Use generate_image to create images, list_models to see models, and list_history/search_gallery to browse local entries.',
      })
    }
    case 'ping':
      return rpcResult(id, {})
    case 'tools/list':
      return rpcResult(id, { tools: toolDefinitions() })
    case 'tools/call': {
      const params = isRecord(request.params) ? request.params : {}
      const name = typeof params.name === 'string' ? params.name : ''
      if (name === 'list_history' || name === 'search_gallery') {
        const args = isRecord(params.arguments) ? params.arguments : {}
        const source = name === 'list_history' ? context.listHistory : context.listGallery
        if (source === undefined) {
          return rpcResult(id, { content: [textContent(`${name} is not available.`)], isError: true })
        }
        try {
          const entries = selectMcpEntries(
            await source(),
            {
              query: typeof args.query === 'string' ? args.query : undefined,
              ...(name === 'search_gallery' && typeof args.tag === 'string' ? { tag: args.tag } : {}),
              limit: typeof args.limit === 'number' ? args.limit : undefined,
            },
            name === 'list_history' ? 10 : 20,
          )
          return rpcResult(id, {
            content: [textContent(entries.length === 0 ? 'No matching entries.' : JSON.stringify(entries, null, 2))],
            structuredContent: { entries },
          })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return rpcResult(id, { content: [textContent(message)], isError: true })
        }
      }
      if (name === 'list_models') {
        const models = context.modelIds()
        return rpcResult(id, {
          content: [textContent(models.length > 0 ? models.join('\n') : 'No image models are configured.')],
          structuredContent: { models },
        })
      }
      if (name !== 'generate_image') return rpcError(id, -32602, `Unknown tool: ${name}`)
      const parsed = parseGatewayImageRequest(isRecord(params.arguments) ? params.arguments : {})
      if (!parsed.ok) {
        return rpcResult(id, { content: [textContent(parsed.message)], isError: true })
      }
      try {
        const result = await context.generate(parsed.request)
        const prompt = parsed.request.prompt
        const model = result.model ?? (parsed.request.model || 'auto')
        const content: Array<Record<string, unknown>> = [
          textContent(`Generated ${result.images.length} image(s) with ${model}: ${prompt}`),
          ...result.images.map(image => ({
            type: 'image',
            data: image.b64,
            mimeType: image.mime,
          })),
        ]
        return rpcResult(id, { content })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return rpcResult(id, { content: [textContent(message)], isError: true })
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${request.method}`)
  }
}
