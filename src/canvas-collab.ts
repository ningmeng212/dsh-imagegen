/** Pure three-way merge used by the canvas collaboration layer.
 *
 * The canvas document is persisted by the host as a whole JSON document with a
 * monotonically increasing `revision`. When two browsers edit at the same time
 * the second save would previously overwrite the first one (or retry with its
 * own stale copy). Merging against the last base document each browser saw
 * keeps independent additions/edits from both sides while preferring the local
 * value on a genuine same-field conflict. */
import type { CanvasDocument, CanvasNode, CanvasConnection } from './protocol.ts'

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function changed(side: unknown, base: unknown): boolean {
  return !same(side, base)
}

/** Field-level merge for one object: fields changed on only one side take that
 *  side, fields changed on both keep the local value, unchanged fields keep base. */
function mergeFields<T extends object>(base: T | undefined, local: T | undefined, remote: T | undefined): T | undefined {
  if (local === undefined) return remote === undefined ? undefined : clone(remote)
  if (remote === undefined) return clone(local)
  if (base === undefined) return clone(local)
  const result: Record<string, unknown> = {}
  const localRecord = local as Record<string, unknown>
  const remoteRecord = remote as Record<string, unknown>
  const baseRecord = base as Record<string, unknown>
  for (const key of new Set([...Object.keys(baseRecord), ...Object.keys(localRecord), ...Object.keys(remoteRecord)])) {
    const b = baseRecord[key]
    const l = localRecord[key]
    const r = remoteRecord[key]
    const localChanged = changed(l, b)
    const remoteChanged = changed(r, b)
    const pick = localChanged ? l : remoteChanged ? r : l
    if (pick !== undefined) result[key] = clone(pick)
  }
  return result as T
}

function mergeEntries<T extends { id: string }>(base: readonly T[], local: readonly T[], remote: readonly T[]): T[] {
  const baseMap = new Map(base.map(entry => [entry.id, entry]))
  const localMap = new Map(local.map(entry => [entry.id, entry]))
  const remoteMap = new Map(remote.map(entry => [entry.id, entry]))
  const ids = [...new Set([...baseMap.keys(), ...remoteMap.keys(), ...localMap.keys()])]
  const merged: T[] = []
  for (const id of ids) {
    const b = baseMap.get(id)
    const l = localMap.get(id)
    const r = remoteMap.get(id)
    if (l === undefined && r === undefined) continue
    if (l === undefined) {
      // Missing locally: a remote-only addition survives; a local deletion
      // wins unless remote also changed that entry (then keep remote's edit).
      if (r === undefined) continue
      if (b === undefined || changed(r, b)) merged.push(clone(r))
      continue
    }
    if (r === undefined) {
      // Missing remotely: a local-only addition survives; a remote deletion
      // wins unless local also changed that entry (then keep local's edit).
      if (b === undefined || changed(l, b)) merged.push(clone(l))
      continue
    }
    if (b === undefined) { merged.push(clone(l)); continue }
    const localChanged = changed(l, b)
    const remoteChanged = changed(r, b)
    if (!localChanged && !remoteChanged) { merged.push(clone(l)); continue }
    if (!localChanged) { merged.push(clone(r)); continue }
    if (!remoteChanged) { merged.push(clone(l)); continue }
    merged.push(mergeFields(b, l, r) ?? clone(l))
  }
  return merged
}

export interface MergeCanvasStats {
  added: number
  removed: number
}

/** Merge local pending edits against a fresh server document. The result carries
 *  `remote.revision` because it is ready to be saved on top of that revision. */
export function mergeCanvasDocuments(baseInput: CanvasDocument | null | undefined, localInput: CanvasDocument, remoteInput: CanvasDocument): CanvasDocument {
  const base = baseInput ?? null
  const local = localInput
  const remote = remoteInput
  const nodes = mergeEntries<CanvasNode>(base?.nodes ?? [], local.nodes, remote.nodes)
  const connections = mergeEntries<CanvasConnection>(base?.connections ?? [], local.connections, remote.connections)

  const pickField = <K extends keyof CanvasDocument>(key: K): CanvasDocument[K] => {
    const b = base?.[key]
    const l = local[key]
    const r = remote[key]
    if (same(l, r)) return clone(l)
    if (base !== null) {
      const localChanged = changed(l, b)
      const remoteChanged = changed(r, b)
      if (localChanged && !remoteChanged) return clone(l)
      if (remoteChanged && !localChanged) return clone(r)
    }
    // Both changed (or no shared base): keep viewport/background/title local so
    // the user's own view is not yanked away; structural fields follow remote.
    if (key === 'title' || key === 'background' || key === 'backgroundImage' || key === 'viewport') return clone(l)
    return clone(r)
  }

  return {
    version: 2,
    id: remote.id,
    title: pickField('title'),
    revision: remote.revision,
    viewport: pickField('viewport'),
    background: pickField('background'),
    ...(pickField('backgroundImage') !== undefined ? { backgroundImage: pickField('backgroundImage') } : {}),
    nodes,
    connections,
    createdAt: remote.createdAt,
    updatedAt: Math.max(remote.updatedAt, local.updatedAt),
  }
}

/** Deterministic color for a collaborator, derived from their client id. */
const PEER_COLORS = ['#e03131', '#1971c2', '#2f9e44', '#f59f00', '#9c36b5', '#0ca678', '#f06595', '#5c7cfa']

export function canvasPeerColor(clientId: string): string {
  let hash = 0
  for (let i = 0; i < clientId.length; i++) hash = (hash * 31 + clientId.charCodeAt(i)) >>> 0
  return PEER_COLORS[hash % PEER_COLORS.length]!
}

export function canvasPeerInitial(name: string): string {
  const trimmed = name.trim()
  return trimmed === '' ? '?' : [...trimmed].slice(0, 1).join('').toUpperCase()
}
