/**
 * Portable multi-turn editing projects and all-branch archives.
 *
 * The dialog keeps turns only in memory. Exporting a project snapshots the
 * branch graph (each turn carries its parent id and image bytes) so a later
 * import restores every branch, not just the visible path. The archive helper
 * lays out each leaf's path under its own `branch-NN/` directory and adds a
 * manifest for external tools.
 */

import type { GeneratedImage } from '../protocol.ts'
import {
  MULTITURN_INSTRUCTION_MAX,
  MULTITURN_MAX_ROUNDS,
  createMultiTurnRound,
  multiTurnLeaves,
  multiTurnPath,
  type MultiTurnBase,
  type MultiTurnRound,
} from './multiturn-edit.ts'

export const MULTITURN_PROJECT_FORMAT = 'dsh-imagegen-multiturn-project'
export const MULTITURN_PROJECT_VERSION = 1
export const MULTITURN_PROJECT_MAX_BYTES = 80 * 1024 * 1024
export const MULTITURN_PROJECT_MAX_ROUNDS = 200
export const MULTITURN_PROJECT_ERRORS = {
  invalid: 'multiturn-project-invalid',
  tooLarge: 'multiturn-project-too-large',
} as const

interface StoredRound {
  id: string
  parentId?: string
  prompt: string
  image: GeneratedImage
  createdAt: number
}

export interface MultiTurnProject {
  format: typeof MULTITURN_PROJECT_FORMAT
  version: typeof MULTITURN_PROJECT_VERSION
  exportedAt: number
  base: MultiTurnBase
  activeId: string
  rounds: StoredRound[]
}

export interface ParsedMultiTurnProject {
  base: MultiTurnBase
  activeId: string
  rounds: MultiTurnRound[]
  exportedAt: number
}

export interface MultiTurnArchiveFile {
  name: string
  data: Uint8Array
}

export interface MultiTurnArchiveBranch {
  index: number
  leafId: string
  prompt: string
  turns: Array<{ turn: number; roundId: string; prompt: string; file: string }>
}

export interface MultiTurnArchive {
  files: MultiTurnArchiveFile[]
  manifest: {
    format: 'dsh-imagegen-multiturn-archive'
    version: 1
    exportedAt: number
    base: MultiTurnBase
    branches: MultiTurnArchiveBranch[]
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalid(): never {
  throw new Error(MULTITURN_PROJECT_ERRORS.invalid)
}

function parseBase(value: unknown): MultiTurnBase {
  if (!isRecord(value)) invalid()
  const model = typeof value.model === 'string' ? value.model.trim() : ''
  const size = typeof value.size === 'string' ? value.size.trim() : ''
  const quality = typeof value.quality === 'string' ? value.quality.trim() : ''
  if (model === '' || size === '' || quality === '') invalid()
  const base: MultiTurnBase = { model, size, quality }
  if (typeof value.qualityTier === 'string' && value.qualityTier.trim() !== '') base.qualityTier = value.qualityTier.trim()
  if (typeof value.detail === 'string' && value.detail.trim() !== '') base.detail = value.detail.trim()
  if (typeof value.channelId === 'string' && value.channelId.trim() !== '') base.channelId = value.channelId.trim()
  if (value.autoRoute === true) base.autoRoute = true
  return base
}

function parseImage(value: unknown): GeneratedImage | null {
  if (!isRecord(value)) return null
  const mime = typeof value.mime === 'string' ? value.mime.trim() : ''
  const b64 = typeof value.b64 === 'string' ? value.b64 : ''
  if (b64 === '' || !/^image\/[a-z0-9.+-]+$/i.test(mime)) return null
  const image: GeneratedImage = { b64, mime }
  if (typeof value.revisedPrompt === 'string') image.revisedPrompt = value.revisedPrompt
  if (typeof value.model === 'string') image.model = value.model
  if (typeof value.width === 'number' && Number.isFinite(value.width)) image.width = Math.max(0, Math.round(value.width))
  if (typeof value.height === 'number' && Number.isFinite(value.height)) image.height = Math.max(0, Math.round(value.height))
  if (typeof value.historyId === 'string') image.historyId = value.historyId
  if (typeof value.historyImageIndex === 'number' && Number.isFinite(value.historyImageIndex)) {
    image.historyImageIndex = Math.max(0, Math.round(value.historyImageIndex))
  }
  if (typeof value.durationMs === 'number' && Number.isFinite(value.durationMs)) image.durationMs = value.durationMs
  if (value.cached === true) image.cached = true
  if (typeof value.channelId === 'string') image.channelId = value.channelId
  if (typeof value.channel === 'string') image.channel = value.channel
  if (typeof value.upstream === 'string') image.upstream = value.upstream
  return image
}

export function exportMultiTurnProject(rounds: MultiTurnRound[], activeId: string | null, base: MultiTurnBase, now = Date.now()): string {
  if (rounds.length === 0) invalid()
  const selected = activeId !== null && rounds.some(round => round.id === activeId)
    ? activeId
    : multiTurnLeaves(rounds).at(-1)?.id ?? rounds[0]!.id
  const project: MultiTurnProject = {
    format: MULTITURN_PROJECT_FORMAT,
    version: MULTITURN_PROJECT_VERSION,
    exportedAt: now,
    base: parseBase(base),
    activeId: selected,
    rounds: rounds.map(({ previewSrc: _previewSrc, ...round }) => round),
  }
  return JSON.stringify(project)
}

export function parseMultiTurnProject(text: string): ParsedMultiTurnProject {
  const byteLength = new TextEncoder().encode(text).length
  if (byteLength > MULTITURN_PROJECT_MAX_BYTES) throw new Error(MULTITURN_PROJECT_ERRORS.tooLarge)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    invalid()
  }
  if (!isRecord(raw) || raw.format !== MULTITURN_PROJECT_FORMAT || raw.version !== MULTITURN_PROJECT_VERSION) invalid()
  if (!Array.isArray(raw.rounds) || raw.rounds.length === 0 || raw.rounds.length > MULTITURN_PROJECT_MAX_ROUNDS) invalid()
  const base = parseBase(raw.base)
  const metas: Array<{ id: string; parentId?: string; prompt: string; image: GeneratedImage; createdAt: number }> = []
  const ids = new Set<string>()
  for (const item of raw.rounds) {
    if (!isRecord(item)) invalid()
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    if (id === '' || id.length > 120 || ids.has(id)) invalid()
    const prompt = typeof item.prompt === 'string' ? item.prompt : null
    if (prompt === null || [...prompt].length > MULTITURN_INSTRUCTION_MAX) invalid()
    const createdAt = typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : null
    if (createdAt === null) invalid()
    const image = parseImage(item.image)
    if (image === null) invalid()
    let parentId: string | undefined
    if (item.parentId !== undefined) {
      if (typeof item.parentId !== 'string' || item.parentId.trim() === '') invalid()
      parentId = item.parentId.trim()
    }
    ids.add(id)
    metas.push({ id, ...(parentId === undefined ? {} : { parentId }), prompt, image, createdAt })
  }
  const byId = new Map(metas.map(meta => [meta.id, meta]))
  const roots = metas.filter(meta => meta.parentId === undefined)
  if (roots.length !== 1) invalid()
  for (const meta of metas) {
    if (meta.parentId !== undefined && !byId.has(meta.parentId)) invalid()
    let current: typeof meta | undefined = meta
    let depth = 0
    const seen = new Set<string>()
    while (current !== undefined) {
      if (seen.has(current.id)) invalid()
      seen.add(current.id)
      depth += 1
      if (depth > MULTITURN_MAX_ROUNDS) invalid()
      current = current.parentId === undefined ? undefined : byId.get(current.parentId)
    }
  }
  const rounds = metas.map(meta => createMultiTurnRound(meta.prompt, meta.image, meta.createdAt, meta.id, meta.parentId))
  const requested = typeof raw.activeId === 'string' ? raw.activeId.trim() : ''
  const activeId = ids.has(requested) ? requested : multiTurnLeaves(rounds).at(-1)?.id ?? rounds[0]!.id
  return {
    base,
    activeId,
    rounds,
    exportedAt: typeof raw.exportedAt === 'number' && Number.isFinite(raw.exportedAt) ? raw.exportedAt : 0,
  }
}

function extensionOf(mime: string): string {
  switch (mime.split(';')[0]!.trim().toLowerCase()) {
    case 'image/jpeg': return 'jpg'
    case 'image/webp': return 'webp'
    case 'image/gif': return 'gif'
    case 'image/avif': return 'avif'
    case 'image/svg+xml': return 'svg'
    default: return 'png'
  }
}

function safeId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
  return cleaned === '' ? 'round' : cleaned
}

function decodeBase64(value: string): Uint8Array | null {
  try {
    const binary = atob(value)
    const data = new Uint8Array(binary.length)
    for (let cursor = 0; cursor < binary.length; cursor += 1) data[cursor] = binary.charCodeAt(cursor)
    return data
  } catch {
    return null
  }
}

export function multiTurnBranchArchive(rounds: MultiTurnRound[], base: MultiTurnBase, now = Date.now()): MultiTurnArchive {
  const leaves = multiTurnLeaves(rounds)
  const files: MultiTurnArchiveFile[] = []
  const branches: MultiTurnArchiveBranch[] = []
  for (let leafIndex = 0; leafIndex < leaves.length; leafIndex += 1) {
    const leaf = leaves[leafIndex]!
    const path = multiTurnPath(rounds, leaf.id)
    const branch: MultiTurnArchiveBranch = {
      index: leafIndex + 1,
      leafId: leaf.id,
      prompt: leaf.prompt,
      turns: [],
    }
    for (let turnIndex = 0; turnIndex < path.length; turnIndex += 1) {
      const round = path[turnIndex]!
      const data = round.image.b64 === '' ? null : decodeBase64(round.image.b64)
      if (data === null) continue
      const name = `branch-${String(leafIndex + 1).padStart(2, '0')}/turn-${String(turnIndex + 1).padStart(2, '0')}-${safeId(round.id)}.${extensionOf(round.image.mime)}`
      files.push({ name, data })
      branch.turns.push({ turn: turnIndex + 1, roundId: round.id, prompt: round.prompt, file: name })
    }
    branches.push(branch)
  }
  if (files.length === 0) throw new Error('multiturn-no-image')
  return {
    files,
    manifest: {
      format: 'dsh-imagegen-multiturn-archive',
      version: 1,
      exportedAt: now,
      base: parseBase(base),
      branches,
    },
  }
}
