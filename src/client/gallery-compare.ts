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

/** Layout of the exported side-by-side compare image (CSS pixels). */
export interface CompareCompositeLayout {
  width: number
  height: number
  padding: number
  gap: number
  headerHeight: number
  /** Destination rect of image A (left). */
  first: { x: number; y: number; width: number; height: number }
  /** Destination rect of image B (right). */
  second: { x: number; y: number; width: number; height: number }
}

/** Max height of each image inside an exported compare composite. */
export const COMPARE_COMPOSITE_MAX_HEIGHT = 1600
const COMPARE_COMPOSITE_PADDING = 24
const COMPARE_COMPOSITE_GAP = 24
const COMPARE_COMPOSITE_HEADER = 48

function positiveDimension(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1
}

/**
 * Compute a side-by-side composite layout: both images share the same height
 * (capped), keep their aspect ratios, and get a header strip for the A/B
 * labels. Images larger than the cap are scaled down, never cropped.
 */
export function compareCompositeLayout(
  first: { width: number; height: number },
  second: { width: number; height: number },
): CompareCompositeLayout {
  const firstWidth = positiveDimension(first.width)
  const firstHeight = positiveDimension(first.height)
  const secondWidth = positiveDimension(second.width)
  const secondHeight = positiveDimension(second.height)
  const height = Math.min(COMPARE_COMPOSITE_MAX_HEIGHT, Math.max(firstHeight, secondHeight))
  const widthA = Math.max(1, Math.round(firstWidth * height / firstHeight))
  const widthB = Math.max(1, Math.round(secondWidth * height / secondHeight))
  const contentWidth = widthA + COMPARE_COMPOSITE_GAP + widthB
  const imageY = COMPARE_COMPOSITE_PADDING + COMPARE_COMPOSITE_HEADER
  return {
    width: contentWidth + COMPARE_COMPOSITE_PADDING * 2,
    height: imageY + height + COMPARE_COMPOSITE_PADDING,
    padding: COMPARE_COMPOSITE_PADDING,
    gap: COMPARE_COMPOSITE_GAP,
    headerHeight: COMPARE_COMPOSITE_HEADER,
    first: { x: COMPARE_COMPOSITE_PADDING, y: imageY, width: widthA, height },
    second: { x: COMPARE_COMPOSITE_PADDING + widthA + COMPARE_COMPOSITE_GAP, y: imageY, width: widthB, height },
  }
}
