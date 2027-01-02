/** Local privacy redaction: mosaic / blur / solid boxes over selected regions. */

import type { ImageGenKey } from './locales.ts'

export type RedactStyle = 'mosaic' | 'blur' | 'solid'

export interface RedactStyleDef {
  id: RedactStyle
  labelKey: ImageGenKey
}

export const REDACT_STYLES: readonly RedactStyleDef[] = [
  { id: 'mosaic', labelKey: 'redact.mosaic' },
  { id: 'blur', labelKey: 'redact.blur' },
  { id: 'solid', labelKey: 'redact.solid' },
]

/** A redaction box in normalized 0..1 image coordinates. */
export interface RedactRegion {
  x: number
  y: number
  width: number
  height: number
}

export interface RedactPixelRect {
  x: number
  y: number
  width: number
  height: number
}

/** Smaller drags are treated as accidental taps. */
export const REDACT_MIN_SIZE = 0.01

export function isRedactStyle(value: unknown): value is RedactStyle {
  return value === 'mosaic' || value === 'blur' || value === 'solid'
}

/** Normalize a drag between two normalized points into a clamped region. */
export function normalizeRedactRect(x0: number, y0: number, x1: number, y1: number): RedactRegion | null {
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null
  const left = Math.max(0, Math.min(1, Math.min(x0, x1)))
  const top = Math.max(0, Math.min(1, Math.min(y0, y1)))
  const right = Math.max(0, Math.min(1, Math.max(x0, x1)))
  const bottom = Math.max(0, Math.min(1, Math.max(y0, y1)))
  const width = right - left
  const height = bottom - top
  if (width < REDACT_MIN_SIZE || height < REDACT_MIN_SIZE) return null
  return { x: left, y: top, width, height }
}

/** Map a normalized region onto integer pixels, rejecting empty results. */
export function redactPixelRect(width: number, height: number, region: RedactRegion): RedactPixelRect | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  const left = Math.max(0, Math.min(width, Math.round(region.x * width)))
  const top = Math.max(0, Math.min(height, Math.round(region.y * height)))
  const right = Math.max(0, Math.min(width, Math.round((region.x + region.width) * width)))
  const bottom = Math.max(0, Math.min(height, Math.round((region.y + region.height) * height)))
  if (right - left < 1 || bottom - top < 1) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** Coarse mosaic cell size for a region (at least 8 device pixels). */
export function redactBlockSize(regionWidth: number, regionHeight: number): number {
  return Math.max(8, Math.round(Math.min(regionWidth, regionHeight) / 16))
}

/** Blur radius scales with the region so small and large boxes both look covered. */
export function redactBlurRadius(regionWidth: number, regionHeight: number): number {
  return Math.max(4, Math.round(Math.min(regionWidth, regionHeight) / 10))
}

function makeCanvas(doc: Document, width: number, height: number): HTMLCanvasElement {
  const canvas = doc.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  return canvas
}

/** Copy the source canvas and redact every region with the chosen style. */
export function applyRedaction(source: HTMLCanvasElement, regions: readonly RedactRegion[], style: RedactStyle): HTMLCanvasElement {
  const doc = source.ownerDocument
  const output = makeCanvas(doc, source.width, source.height)
  const context = output.getContext('2d')
  if (context === null) throw new Error('2D canvas is unavailable')
  context.drawImage(source, 0, 0)
  for (const region of regions) {
    const rect = redactPixelRect(source.width, source.height, region)
    if (rect === null) continue
    if (style === 'solid') {
      context.fillStyle = '#111111'
      context.fillRect(rect.x, rect.y, rect.width, rect.height)
      continue
    }
    if (style === 'blur') {
      context.save()
      context.beginPath()
      context.rect(rect.x, rect.y, rect.width, rect.height)
      context.clip()
      context.filter = `blur(${redactBlurRadius(rect.width, rect.height)}px)`
      context.drawImage(source, rect.x, rect.y, rect.width, rect.height, rect.x, rect.y, rect.width, rect.height)
      context.restore()
      continue
    }
    const block = redactBlockSize(rect.width, rect.height)
    const smallWidth = Math.max(1, Math.round(rect.width / block))
    const smallHeight = Math.max(1, Math.round(rect.height / block))
    const small = makeCanvas(doc, smallWidth, smallHeight)
    const smallContext = small.getContext('2d')
    if (smallContext === null) continue
    smallContext.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, smallWidth, smallHeight)
    context.save()
    context.imageSmoothingEnabled = false
    context.drawImage(small, 0, 0, smallWidth, smallHeight, rect.x, rect.y, rect.width, rect.height)
    context.restore()
  }
  return output
}
