import type { HistoryEntry } from '../protocol.ts'
import type { StatsPeriod } from './history-stats.ts'

export const UNKNOWN_MODEL = 'unknown'

export interface ModelLeaderboardRow {
  model: string
  /** Runs (history entries) saved inside the selected period. */
  runs: number
  /** Output images saved inside the selected period. */
  images: number
  /** Mean generation time per timed image; null when no duration was saved. */
  averageDurationMs: number | null
  /** Gallery images for this model saved inside the selected period. */
  galleryImages: number
  /** Gallery images divided by output images, clamped to [0, 1]. */
  adoptionRate: number | null
}

type Entry = Pick<HistoryEntry, 'createdAt' | 'model' | 'images'>

function periodStart(period: StatsPeriod, now: Date): Date {
  const year = now.getFullYear()
  const month = now.getMonth()
  return period === 'week' ? new Date(year, month, now.getDate() - 6) : new Date(year, month, 1)
}

function modelKey(entry: Pick<HistoryEntry, 'model'>): string {
  return entry.model?.trim() || UNKNOWN_MODEL
}

/**
 * Rank local models by gallery adoption, then output volume. Everything is
 * computed from the history and gallery entries already loaded in the browser:
 * no upstream call and no stored counters.
 */
export function modelLeaderboard(
  entries: readonly Entry[],
  gallery: readonly Pick<HistoryEntry, 'createdAt' | 'model' | 'images'>[],
  period: StatsPeriod,
  now: Date,
): ModelLeaderboardRow[] {
  const start = periodStart(period, now).getTime()
  const end = now.getTime()
  const rows = new Map<string, { runs: number; images: number; timeTotal: number; timeCount: number }>()
  for (const entry of entries) {
    if (entry.createdAt < start || entry.createdAt > end) continue
    const key = modelKey(entry)
    const row = rows.get(key) ?? { runs: 0, images: 0, timeTotal: 0, timeCount: 0 }
    row.runs += 1
    row.images += entry.images.length
    for (const image of entry.images) {
      const duration = image.durationMs
      if (image.cached === true || typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) continue
      row.timeTotal += duration
      row.timeCount += 1
    }
    rows.set(key, row)
  }
  const galleryCounts = new Map<string, number>()
  for (const entry of gallery) {
    if (entry.createdAt < start || entry.createdAt > end) continue
    const key = modelKey(entry)
    galleryCounts.set(key, (galleryCounts.get(key) ?? 0) + entry.images.length)
  }
  return [...rows.entries()].map(([model, row]) => {
    const galleryImages = galleryCounts.get(model) ?? 0
    return {
      model,
      runs: row.runs,
      images: row.images,
      averageDurationMs: row.timeCount === 0 ? null : Math.round(row.timeTotal / row.timeCount),
      galleryImages,
      adoptionRate: row.images === 0 ? null : Math.min(1, galleryImages / row.images),
    }
  }).sort((left, right) => {
    const adoption = (right.adoptionRate ?? -1) - (left.adoptionRate ?? -1)
    if (adoption !== 0) return adoption
    if (right.images !== left.images) return right.images - left.images
    if (right.runs !== left.runs) return right.runs - left.runs
    return left.model.localeCompare(right.model)
  })
}
