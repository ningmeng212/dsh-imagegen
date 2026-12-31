/**
 * Multi-turn image editing helpers.
 *
 * Each turn sends only the newest image plus the new instruction, so the
 * amount of context sent upstream stays constant while the conversation can
 * continue for several rounds. Rounds live in the dialog unless the user
 * exports a project file; nothing is written to localStorage or the host
 * besides the normal generation history.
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
  /** Parent round for branching; the initial round has no parent. */
  parentId?: string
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

export function createMultiTurnRound(prompt: string, image: GeneratedImage, now = Date.now(), id?: string, parentId?: string): MultiTurnRound {
  return {
    id: id ?? `multiturn-${now}-${Math.random().toString(36).slice(2, 9)}`,
    ...(parentId === undefined ? {} : { parentId }),
    prompt,
    image,
    previewSrc: imageDataUrl(image),
    createdAt: now,
  }
}

export function appendMultiTurnRound(rounds: MultiTurnRound[], round: MultiTurnRound): MultiTurnRound[] {
  return [...rounds, round].slice(-MULTITURN_MAX_ROUNDS)
}

/** Walks parent links from a leaf and returns the active path in chronological order. */
export function multiTurnPath(rounds: MultiTurnRound[], leafId: string | null | undefined): MultiTurnRound[] {
  if (leafId == null) return []
  const byId = new Map(rounds.map(round => [round.id, round]))
  const path: MultiTurnRound[] = []
  const seen = new Set<string>()
  let current = byId.get(leafId)
  while (current !== undefined && !seen.has(current.id) && path.length < MULTITURN_MAX_ROUNDS * 4) {
    seen.add(current.id)
    path.unshift(current)
    current = current.parentId === undefined ? undefined : byId.get(current.parentId)
  }
  return path
}

/** Appends a branch node without discarding sibling branches. */
export function appendMultiTurnBranch(rounds: MultiTurnRound[], round: MultiTurnRound): MultiTurnRound[] {
  if (round.parentId === undefined) return [...rounds, round]
  const parentPath = multiTurnPath(rounds, round.parentId)
  if (parentPath.length === 0 || parentPath.length >= MULTITURN_MAX_ROUNDS) return rounds
  return [...rounds, round]
}

/** Leaves are the tip of each retained branch, including the current path. */
export function multiTurnLeaves(rounds: MultiTurnRound[]): MultiTurnRound[] {
  const parents = new Set<string>()
  for (const round of rounds) {
    if (round.parentId !== undefined) parents.add(round.parentId)
  }
  return rounds.filter(round => !parents.has(round.id))
}

export interface MultiTurnBranchPath {
  leafId: string
  leaf: MultiTurnRound
  path: MultiTurnRound[]
}

/**
 * One column per retained branch for side-by-side comparison: the leaf plus
 * its full parent chain in chronological order.
 */
export function multiTurnBranchPaths(rounds: MultiTurnRound[]): MultiTurnBranchPath[] {
  return multiTurnLeaves(rounds).map(leaf => ({ leafId: leaf.id, leaf, path: multiTurnPath(rounds, leaf.id) }))
}

/**
 * Pick two distinct retained leaves for the A/B slider. Invalid or duplicate
 * selections fall back to the first two leaves in stored order.
 */
export function resolveMultiTurnBranchPair(
  leaves: MultiTurnRound[],
  first?: string | null,
  second?: string | null,
): { a: string; b: string } | undefined {
  if (leaves.length < 2) return undefined
  const a = leaves.find(leaf => leaf.id === first)?.id ?? leaves[0].id
  const b = leaves.find(leaf => leaf.id === second && leaf.id !== a)?.id
    ?? leaves.find(leaf => leaf.id !== a)?.id
  return b === undefined ? undefined : { a, b }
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
