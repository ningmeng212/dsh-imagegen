/**
 * Pure helpers for multi-ratio smart cropping on export. The browser only
 * supplies decoded luminance samples and canvas pixels; all geometry and the
 * saliency focus estimate stay deterministic so they can be unit-tested.
 */

export type CropRatioId = 'square' | 'portrait45' | 'portrait34' | 'wide169' | 'tall916'

export interface CropRatioOption {
  id: CropRatioId
  label: string
  /** Output width / height. */
  ratio: number
}

export const CROP_RATIOS: readonly CropRatioOption[] = [
  { id: 'square', label: '1:1', ratio: 1 },
  { id: 'portrait45', label: '4:5', ratio: 4 / 5 },
  { id: 'portrait34', label: '3:4', ratio: 3 / 4 },
  { id: 'wide169', label: '16:9', ratio: 16 / 9 },
  { id: 'tall916', label: '9:16', ratio: 9 / 16 },
]

export interface CropFocus {
  /** Normalized 0–1 coordinates in the source image. */
  x: number
  y: number
}

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

function finitePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback
}

export function clampCropFocus(focus?: Partial<CropFocus>): CropFocus {
  const x = Number.isFinite(focus?.x) ? focus!.x! : 0.5
  const y = Number.isFinite(focus?.y) ? focus!.y! : 0.5
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) }
}

/** The largest rectangle of the requested aspect around the focus point. */
export function cropRectFor(width: number, height: number, ratio: number, focus?: Partial<CropFocus>): CropRect {
  const safeWidth = finitePositive(width, 1)
  const safeHeight = finitePositive(height, 1)
  const target = finitePositive(ratio, 1)
  let cropWidth: number
  let cropHeight: number
  if (safeWidth / safeHeight > target) {
    cropHeight = safeHeight
    cropWidth = safeHeight * target
  } else {
    cropWidth = safeWidth
    cropHeight = safeWidth / target
  }
  const point = clampCropFocus(focus)
  const maxX = Math.max(0, safeWidth - cropWidth)
  const maxY = Math.max(0, safeHeight - cropHeight)
  const x = Math.min(maxX, Math.max(0, point.x * safeWidth - cropWidth / 2))
  const y = Math.min(maxY, Math.max(0, point.y * safeHeight - cropHeight / 2))
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(1, Math.round(cropWidth)),
    height: Math.max(1, Math.round(cropHeight)),
  }
}

/**
 * Estimate a subject focus from a small luminance grid. Sobel edge energy is
 * accumulated as a weighted centroid with a mild centre bias: busy edges tend
 * to mark the subject, while the bias keeps uniform backgrounds from sending
 * the focus to a random border pixel.
 */
export function gridFocusFromLuminance(luminance: readonly number[], columns: number, rows: number): CropFocus {
  const cols = Math.floor(columns)
  const rws = Math.floor(rows)
  if (cols < 3 || rws < 3 || luminance.length < cols * rws) return { x: 0.5, y: 0.5 }
  let total = 0
  let sx = 0
  let sy = 0
  const at = (x: number, y: number): number => luminance[y * cols + x] ?? 0
  for (let y = 1; y < rws - 1; y += 1) {
    for (let x = 1; x < cols - 1; x += 1) {
      const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)
        + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)
      const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)
        + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)
      const energy = gx * gx + gy * gy
      if (energy <= 0) continue
      const nx = x / (cols - 1)
      const ny = y / (rws - 1)
      const centreBias = 1 - 0.35 * Math.hypot(nx - 0.5, ny - 0.5)
      const weight = energy * centreBias
      total += weight
      sx += nx * weight
      sy += ny * weight
    }
  }
  if (total <= 0) return { x: 0.5, y: 0.5 }
  return { x: Math.min(1, Math.max(0, sx / total)), y: Math.min(1, Math.max(0, sy / total)) }
}

/** Build a readable lower-case ratio suffix for filenames. */
export function cropSuffix(option: CropRatioOption): string {
  return option.label.replace(':', 'x')
}
