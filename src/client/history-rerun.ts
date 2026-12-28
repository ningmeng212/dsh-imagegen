/** Rebuild a submission from a saved history record for one-click reruns. */
import type { GenerateRequest, HistoryEntry } from '../protocol.ts'

export interface RerunModelTarget {
  model: string
  channelId: string
}

/** Thread entries are versions of one run: only the newest version is rerun. */
export function historyEntriesToRerun(group: { kind: string; entries: HistoryEntry[] }): HistoryEntry[] {
  if (group.entries.length === 0) return []
  return group.kind === 'thread' ? [group.entries[0]!] : group.entries
}

/** Historical refs are restored as data URLs before calling this builder. */
export function buildHistoryRerunRequest(
  entry: HistoryEntry,
  target: RerunModelTarget,
  options: { referenceImages?: string[]; comparisonId?: string; comparisonModels?: string[]; preserveProvenance?: boolean } = {},
): GenerateRequest {
  const images = options.referenceImages ?? []
  const request: GenerateRequest = {
    mode: entry.mode,
    model: target.model,
    // A history rerun is an explicit request for a fresh upstream generation.
    noCache: true,
    prompt: entry.prompt,
    size: entry.size,
    quality: entry.quality,
    ...(entry.qualityTier === undefined ? {} : { qualityTier: entry.qualityTier }),
    n: entry.n,
    detail: entry.detail,
    ...(target.channelId === '' ? {} : { channelId: target.channelId }),
    ...(entry.categoryId === undefined ? {} : { categoryId: entry.categoryId }),
    ...(entry.refName === undefined || entry.refName === '' ? {} : { refName: entry.refName }),
  }
  if (entry.mode === 'edit' && images.length > 0) {
    request.image = images[0]!
    if (images.length > 1) request.images = images.slice(1)
    if (options.preserveProvenance !== false) {
      if (entry.parentId !== undefined) request.parentId = entry.parentId
      if (entry.parentImageIndex !== undefined) request.parentImageIndex = entry.parentImageIndex
    }
  }
  if (options.comparisonId !== undefined) request.comparisonId = options.comparisonId
  if (options.comparisonModels !== undefined && options.comparisonModels.length > 0) request.comparisonModels = options.comparisonModels
  return request
}
