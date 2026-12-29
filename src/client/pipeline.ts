/**
 * Local, saveable image pipelines: generate once, then post-process the result
 * with the same browser-side helpers used by the image menu (background removal
 * and text watermark). Everything here is free of DOM dependencies so the
 * storage and orchestration rules stay unit-testable.
 */

import {
  DEFAULT_WATERMARK_OPTIONS,
  normalizeWatermarkOptions,
  type WatermarkOptions,
} from './brand-watermark.ts'
import type { GeneratedImage, GenerateRequest, GenerateResult, GenerateMode } from '../protocol.ts'

export const PIPELINE_STORAGE_KEY = 'dsh-imagegen:pipelines'
export const MAX_PIPELINES = 20
export const MAX_PIPELINE_STEPS = 3

export type PipelineStep =
  | { kind: 'remove-background' }
  | { kind: 'watermark'; options: WatermarkOptions }

/** The text-to-image request a pipeline remembers. */
export interface PipelineRequest {
  mode: GenerateMode
  model: string
  prompt: string
  size: string
  quality: string
  qualityTier?: string
  n: number
  detail: string
  channelId?: string
  autoRoute?: boolean
}

export interface PipelineRecipe {
  id: string
  name: string
  request: PipelineRequest
  steps: PipelineStep[]
  createdAt: number
  updatedAt: number
}

export interface PipelineRunDeps {
  generate: (request: GenerateRequest) => Promise<GenerateResult>
  /** Resolve undefined when the matting helper found no removable background. */
  removeBackground: (src: string) => Promise<string | undefined>
  watermark: (src: string, options: WatermarkOptions) => Promise<{ image: string; width: number; height: number }>
}

export interface PipelineRunResult {
  images: GeneratedImage[]
  skippedBackground: number
}

function clampCount(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? Math.min(4, Math.max(1, Math.trunc(number))) : 1
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Strip references/masks and keep only the reproducible text-generation fields. */
export function normalizePipelineRequest(input: Partial<GenerateRequest>): PipelineRequest {
  const autoRoute = input.autoRoute === true
  const channelId = trimmed(input.channelId)
  const qualityTier = trimmed(input.qualityTier)
  return {
    mode: 'text',
    model: autoRoute ? 'auto' : trimmed(input.model),
    prompt: trimmed(input.prompt),
    size: trimmed(input.size) || 'auto',
    quality: trimmed(input.quality) || 'auto',
    ...(qualityTier === '' ? {} : { qualityTier }),
    n: clampCount(input.n),
    detail: trimmed(input.detail),
    ...(channelId === '' ? {} : { channelId }),
    ...(autoRoute ? { autoRoute: true } : {}),
  }
}

export function normalizePipelineSteps(input: unknown): PipelineStep[] {
  if (!Array.isArray(input)) return []
  const steps: PipelineStep[] = []
  for (const raw of input) {
    if (steps.length >= MAX_PIPELINE_STEPS) break
    if (raw === null || typeof raw !== 'object') continue
    const record = raw as { kind?: unknown; options?: unknown }
    if (record.kind === 'remove-background') {
      steps.push({ kind: 'remove-background' })
      continue
    }
    if (record.kind === 'watermark') {
      const options = record.options !== null && typeof record.options === 'object'
        ? record.options as Partial<WatermarkOptions>
        : {}
      const normalized = normalizeWatermarkOptions({
        text: trimmed(options.text),
        position: options.position ?? DEFAULT_WATERMARK_OPTIONS.position,
        opacity: options.opacity ?? DEFAULT_WATERMARK_OPTIONS.opacity,
        size: options.size ?? DEFAULT_WATERMARK_OPTIONS.size,
      })
      if (normalized.text !== '') steps.push({ kind: 'watermark', options: normalized })
    }
  }
  return steps
}

export function normalizePipelineRecipe(input: unknown): PipelineRecipe | null {
  if (input === null || typeof input !== 'object') return null
  const record = input as {
    id?: unknown; name?: unknown; request?: unknown; steps?: unknown; createdAt?: unknown; updatedAt?: unknown
  }
  const id = trimmed(record.id)
  const name = trimmed(record.name)
  if (id === '' || name === '') return null
  if (record.request === null || typeof record.request !== 'object') return null
  const request = normalizePipelineRequest(record.request as Partial<GenerateRequest>)
  if (request.model === '' || request.prompt === '') return null
  const createdAt = typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : Date.now()
  const updatedAt = typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) ? record.updatedAt : createdAt
  return {
    id,
    name: name.slice(0, 80),
    request,
    steps: normalizePipelineSteps(record.steps),
    createdAt,
    updatedAt,
  }
}

export function createPipelineRecipe(
  name: string,
  request: Partial<GenerateRequest>,
  steps: PipelineStep[],
  options: { now?: number; id?: string } = {},
): PipelineRecipe {
  const now = options.now ?? Date.now()
  const id = options.id ?? (globalThis.crypto?.randomUUID?.() ?? `pipeline-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`)
  const recipe = normalizePipelineRecipe({ id, name, request, steps, createdAt: now, updatedAt: now })
  if (recipe === null) throw new Error('Pipeline needs a name, model, and prompt')
  return recipe
}

/** Replace an existing id in place or prepend a new one, capped at MAX_PIPELINES. */
export function upsertPipelineRecipe(recipes: PipelineRecipe[], recipe: PipelineRecipe): PipelineRecipe[] {
  return [recipe, ...recipes.filter(item => item.id !== recipe.id)]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, MAX_PIPELINES)
}

export function removePipelineRecipe(recipes: PipelineRecipe[], id: string): PipelineRecipe[] {
  return recipes.filter(item => item.id !== id)
}

type PipelineStorage = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): PipelineStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

export function loadPipelineRecipes(storage: PipelineStorage | undefined = defaultStorage()): PipelineRecipe[] {
  if (storage === undefined) return []
  try {
    const parsed: unknown = JSON.parse(storage.getItem(PIPELINE_STORAGE_KEY) ?? 'null')
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(normalizePipelineRecipe)
      .filter((item): item is PipelineRecipe => item !== null)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, MAX_PIPELINES)
  } catch {
    return []
  }
}

export function savePipelineRecipes(
  recipes: PipelineRecipe[],
  storage: PipelineStorage | undefined = defaultStorage(),
): PipelineRecipe[] {
  const clean = recipes
    .map(normalizePipelineRecipe)
    .filter((item): item is PipelineRecipe => item !== null)
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, MAX_PIPELINES)
  if (storage !== undefined) {
    try { storage.setItem(PIPELINE_STORAGE_KEY, JSON.stringify(clean)) } catch { /* localStorage may be unavailable */ }
  }
  return clean
}

export function pipelineGenerateRequest(recipe: PipelineRecipe): GenerateRequest {
  const request = recipe.request
  return {
    mode: 'text',
    model: request.model,
    prompt: request.prompt,
    size: request.size,
    quality: request.quality,
    ...(request.qualityTier === undefined ? {} : { qualityTier: request.qualityTier }),
    n: request.n,
    detail: request.detail,
    ...(request.channelId === undefined ? {} : { channelId: request.channelId }),
    ...(request.autoRoute === true ? { autoRoute: true } : {}),
  }
}

export function imageDataUrl(image: Pick<GeneratedImage, 'b64' | 'mime'>): string {
  return `data:${image.mime};base64,${image.b64}`
}

export function generatedImageFromDataUrl(src: string, width?: number, height?: number): GeneratedImage {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/su.exec(src)
  if (match === null || match[1] === undefined || match[2] === undefined) {
    throw new Error('Pipeline output is not an image data URL')
  }
  return {
    b64: match[2],
    mime: match[1],
    ...(typeof width === 'number' && Number.isFinite(width) ? { width } : {}),
    ...(typeof height === 'number' && Number.isFinite(height) ? { height } : {}),
  }
}

/** Run one saved recipe: generate, then apply its post-processing steps in order. */
export async function runPipelineRecipe(recipe: PipelineRecipe, deps: PipelineRunDeps): Promise<PipelineRunResult> {
  const generated = await deps.generate(pipelineGenerateRequest(recipe))
  let skippedBackground = 0
  const images: GeneratedImage[] = []
  for (const image of generated.images) {
    let src = imageDataUrl(image)
    let width = image.width
    let height = image.height
    for (const step of recipe.steps) {
      if (step.kind === 'remove-background') {
        const removed = await deps.removeBackground(src)
        if (removed === undefined) skippedBackground += 1
        else src = removed
      } else {
        const marked = await deps.watermark(src, step.options)
        src = marked.image
        width = marked.width
        height = marked.height
      }
    }
    images.push(generatedImageFromDataUrl(src, width, height))
  }
  return { images, skippedBackground }
}
