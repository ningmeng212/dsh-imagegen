/**
 * Multi-turn image editing helpers.
 *
 * Each turn sends only the newest image plus the new instruction, so the
 * amount of context sent upstream stays constant while the conversation can
 * continue for several rounds. Rounds live only in the dialog; nothing is
 * written to localStorage or the host besides the normal generation history.
 */

import type { GenerateRequest, GeneratedImage } from '../protocol.ts'

export const MULTITURN_MAX_ROUNDS = 12
export const MULTITURN_INSTRUCTION_MAX = 2000

export interface MultiTurnBase {
  model: string
  size: string
  quality: string
  qualityTier?: string
  detail?: string
  channelId?: string
  autoRoute?: boolean
}

export interface MultiTurnRound {
  id: string
  /** Empty for the initial source image. */
  prompt: string
  image: GeneratedImage
  /** Data URL used to display the image in the conversation. */
  previewSrc: string
  createdAt: number
}

export function imageDataUrl(image: GeneratedImage): string {
  return `data:${image.mime || 'image/png'};base64,${image.b64}`
}

export function validateMultiTurnInstruction(input: string): 'empty' | 'too-long' | undefined {
  const text = input.trim()
  if (text === '') return 'empty'
  if ([...text].length > MULTITURN_INSTRUCTION_MAX) return 'too-long'
  return undefined
}

export function createMultiTurnRound(prompt: string, image: GeneratedImage, now = Date.now(), id?: string): MultiTurnRound {
  return {
    id: id ?? `multiturn-${now}-${Math.random().toString(36).slice(2, 9)}`,
    prompt,
    image,
    previewSrc: imageDataUrl(image),
    createdAt: now,
  }
}

export function appendMultiTurnRound(rounds: MultiTurnRound[], round: MultiTurnRound): MultiTurnRound[] {
  return [...rounds, round].slice(-MULTITURN_MAX_ROUNDS)
}

export function buildMultiTurnRequest(current: GeneratedImage, instruction: string, base: MultiTurnBase): GenerateRequest {
  const prompt = instruction.trim()
  const request: GenerateRequest = {
    mode: 'edit',
    model: base.model,
    prompt,
    size: base.size,
    quality: base.quality,
    n: 1,
    detail: base.detail ?? '',
    noCache: true,
    image: imageDataUrl(current),
  }
  if (base.qualityTier !== undefined && base.qualityTier !== '') request.qualityTier = base.qualityTier
  if (base.channelId !== undefined && base.channelId !== '') request.channelId = base.channelId
  if (base.autoRoute === true) request.autoRoute = true
  if (current.historyId !== undefined) {
    request.parentId = current.historyId
    request.parentImageIndex = current.historyImageIndex ?? 0
  }
  return request
}
