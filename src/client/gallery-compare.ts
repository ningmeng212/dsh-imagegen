import type { HistoryEntry } from '../protocol.ts'

/**
 * Slider-comparison helpers for the gallery.
 *
 * The gallery comparison view puts two saved works on top of each other and
 * lets the user drag a divider between them. These pure helpers keep the
 * selection and value rules testable outside the browser.
 */

/** First two distinct, non-empty ids in selection order, or undefined. */
export function galleryComparePair(ids: Iterable<string>): readonly [string, string] | undefined {
  let first: string | undefined
  for (const id of ids) {
    if (typeof id !== 'string' || id === '') continue
    if (first === undefined) {
      first = id
      continue
    }
    if (id !== first) return [first, id]
  }
  return undefined
}

/** Clamp a slider value to the 0–100 percentage range used by the compare view. */
export function clampComparePosition(value: number): number {
  if (!Number.isFinite(value)) return 50
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** Resolve the two entries for a pair of ids, keeping selection order. */
export function resolveCompareEntries(
  entries: readonly HistoryEntry[],
  pair: readonly [string, string] | null | undefined,
): readonly [HistoryEntry, HistoryEntry] | undefined {
  if (pair === null || pair === undefined) return undefined
  const first = entries.find(entry => entry.id === pair[0])
  const second = entries.find(entry => entry.id === pair[1])
  return first === undefined || second === undefined ? undefined : [first, second]
}
