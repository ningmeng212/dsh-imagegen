import { canvasToDataUrl, loadRaster } from './image-ops.ts'
import type { GeneratedImage } from '../protocol.ts'

export type WatermarkPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' | 'tile'

export interface WatermarkOptions {
  text: string
  position: WatermarkPosition
  /** 0–1 */
  opacity: number
  /** Font size as a fraction of the image's shorter side. */
  size: number
}

export interface WatermarkResult {
  image: string
  width: number
  height: number
}

export const WATERMARK_POSITIONS: WatermarkPosition[] = [
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'center',
  'tile',
]

export const DEFAULT_WATERMARK_OPTIONS: Omit<WatermarkOptions, 'text'> = {
  position: 'bottom-right',
  opacity: 0.75,
  size: 0.04,
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))
}

export function normalizeWatermarkOptions(options: WatermarkOptions): WatermarkOptions {
  return {
    text: options.text.trim(),
    position: WATERMARK_POSITIONS.includes(options.position) ? options.position : 'bottom-right',
    opacity: clamp(options.opacity, 0.05, 1),
    size: clamp(options.size, 0.015, 0.2),
  }
}

/**
 * Compute watermark anchors in CSS pixels. Kept free of canvas APIs so the
 * placement rules can be unit-tested without a browser.
 */
export function watermarkPlacements(
  width: number,
  height: number,
  textWidth: number,
  fontSize: number,
  position: WatermarkPosition,
): Array<{ x: number; y: number }> {
  const padding = Math.max(8, Math.round(Math.min(width, height) * 0.03))
  const halfText = textWidth / 2
  const left = padding + halfText
  const right = Math.max(left, width - padding - halfText)
  const top = padding + fontSize / 2
  const bottom = Math.max(top, height - padding - fontSize / 2)
  const center: { x: number; y: number } = { x: width / 2, y: height / 2 }

  switch (position) {
    case 'top-left': return [{ x: left, y: top }]
    case 'top-right': return [{ x: right, y: top }]
    case 'bottom-left': return [{ x: left, y: bottom }]
    case 'bottom-right': return [{ x: right, y: bottom }]
    case 'center': return [center]
    case 'tile': {
      const stepX = Math.max(textWidth + padding * 2, width * 0.3)
      const stepY = Math.max(fontSize * 4, height * 0.16)
      const columns = Math.max(1, Math.floor(width / stepX))
      const rows = Math.max(1, Math.floor(height / stepY))
      const actualX = width / columns
      const actualY = height / rows
      const placements: Array<{ x: number; y: number }> = []
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          placements.push({ x: (column + 0.5) * actualX, y: (row + 0.5) * actualY })
        }
      }
      return placements
    }
  }
}

/** Draw a text watermark on a copy of the image, entirely in the browser. */
export async function addWatermarkToImage(src: string, rawOptions: WatermarkOptions): Promise<WatermarkResult> {
  const options = normalizeWatermarkOptions(rawOptions)
  if (options.text === '') throw new Error('Watermark text is empty')

  const canvas = await loadRaster(src, 0)
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('Canvas is not available')

  const shortSide = Math.min(canvas.width, canvas.height)
  const fontSize = Math.max(12, Math.round(shortSide * options.size))
  context.save()
  context.font = `700 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`
  const textWidth = context.measureText(options.text).width
  const placements = watermarkPlacements(canvas.width, canvas.height, textWidth, fontSize, options.position)
  context.globalAlpha = options.opacity
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.lineWidth = Math.max(2, Math.round(fontSize * 0.09))
  context.strokeStyle = 'rgba(0, 0, 0, 0.45)'
  context.fillStyle = '#ffffff'
  for (const placement of placements) {
    context.strokeText(options.text, placement.x, placement.y)
    context.fillText(options.text, placement.x, placement.y)
  }
  context.restore()
  return { image: canvasToDataUrl(canvas), width: canvas.width, height: canvas.height }
}

export function watermarkedImage(dataUrl: string, width: number, height: number): GeneratedImage {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:image/') || comma < 0) throw new Error('Watermarked image is invalid')
  return { b64: dataUrl.slice(comma + 1), mime: 'image/png', width, height }
}
