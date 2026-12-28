import { canvasToDataUrl, loadRaster } from './image-ops.ts'

export const OUTPAINT_RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'] as const
export type OutpaintRatio = (typeof OUTPAINT_RATIOS)[number]

export interface OutpaintPlan {
  width: number
  height: number
  x: number
  y: number
  sourceWidth: number
  sourceHeight: number
  expanded: boolean
}

export interface OutpaintAssets {
  image: string
  mask: string
  plan: OutpaintPlan
}

/** The original image stays opaque (protected); only the new border is editable. */
export function outpaintMaskRect(plan: OutpaintPlan): { x: number; y: number; width: number; height: number } {
  return { x: plan.x, y: plan.y, width: plan.sourceWidth, height: plan.sourceHeight }
}

/** Parse an `W:H` ratio; malformed or non-positive input is rejected. */
export function parseOutpaintRatio(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(value.trim())
  if (match === null) return undefined
  const width = Number(match[1])
  const height = Number(match[2])
  if (!(width > 0) || !(height > 0)) return undefined
  return width / height
}

/**
 * Expand the shorter side so the image reaches the target ratio without
 * cropping the original. The source stays centered; `x`/`y` are its offset in
 * the expanded canvas.
 */
export function outpaintPlan(width: number, height: number, ratio: string): OutpaintPlan | undefined {
  if (!(width > 0) || !(height > 0)) return undefined
  const target = parseOutpaintRatio(ratio)
  if (target === undefined) return undefined
  const roundedWidth = Math.max(1, Math.round(width))
  const roundedHeight = Math.max(1, Math.round(height))
  const current = roundedWidth / roundedHeight
  let nextWidth = roundedWidth
  let nextHeight = roundedHeight
  if (Math.abs(current - target) < 1e-6) {
    return { width: nextWidth, height: nextHeight, x: 0, y: 0, sourceWidth: roundedWidth, sourceHeight: roundedHeight, expanded: false }
  }
  if (current < target) nextWidth = Math.max(roundedWidth + 1, Math.round(roundedHeight * target))
  else nextHeight = Math.max(roundedHeight + 1, Math.round(roundedWidth / target))
  return {
    width: nextWidth,
    height: nextHeight,
    x: Math.floor((nextWidth - roundedWidth) / 2),
    y: Math.floor((nextHeight - roundedHeight) / 2),
    sourceWidth: roundedWidth,
    sourceHeight: roundedHeight,
    expanded: nextWidth > roundedWidth || nextHeight > roundedHeight,
  }
}

/**
 * Build the padded reference and its PNG alpha mask in the browser. The center
 * stays opaque (protected), while the new border is transparent (editable) so
 * an images/edits model can fill only the extension.
 */
export async function createOutpaintAssets(src: string, ratio: OutpaintRatio): Promise<OutpaintAssets | undefined> {
  const source = await loadRaster(src, 0)
  const plan = outpaintPlan(source.width, source.height, ratio)
  if (plan === undefined) throw new Error('outpaint ratio is invalid')
  if (!plan.expanded) return undefined
  const document = globalThis.document
  const canvas = document.createElement('canvas')
  canvas.width = plan.width
  canvas.height = plan.height
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('canvas unavailable')
  // A soft cover fill keeps the extension from looking like a hard blank frame.
  context.fillStyle = '#e5e7eb'
  context.fillRect(0, 0, canvas.width, canvas.height)
  const scale = Math.max(canvas.width / source.width, canvas.height / source.height)
  const coverWidth = source.width * scale
  const coverHeight = source.height * scale
  context.save()
  context.globalAlpha = 0.65
  try { context.filter = 'blur(18px)' } catch { /* older browsers ignore canvas filters */ }
  context.drawImage(source, (canvas.width - coverWidth) / 2, (canvas.height - coverHeight) / 2, coverWidth, coverHeight)
  context.restore()
  context.drawImage(source, plan.x, plan.y, source.width, source.height)

  const mask = document.createElement('canvas')
  mask.width = plan.width
  mask.height = plan.height
  const maskContext = mask.getContext('2d')
  if (maskContext === null) throw new Error('canvas unavailable')
  const opaque = outpaintMaskRect(plan)
  maskContext.fillStyle = '#ffffff'
  // MaskEditor convention: transparent pixels are editable. Keep the original
  // area opaque and leave the padded border transparent for the model to fill.
  maskContext.fillRect(opaque.x, opaque.y, opaque.width, opaque.height)
  return { image: canvasToDataUrl(canvas), mask: canvasToDataUrl(mask), plan }
}
