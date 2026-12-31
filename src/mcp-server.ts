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

export interface McpContext {
  version: string
  modelIds: () => string[]
  generate: (request: GenerateRequest) => Promise<Pick<GenerateResult, 'images'> & { model?: string }>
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
        instructions: 'Use generate_image to create images through the local dsh-imagegen models.',
      })
    }
    case 'ping':
      return rpcResult(id, {})
    case 'tools/list':
      return rpcResult(id, { tools: toolDefinitions() })
    case 'tools/call': {
      const params = isRecord(request.params) ? request.params : {}
      const name = typeof params.name === 'string' ? params.name : ''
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
