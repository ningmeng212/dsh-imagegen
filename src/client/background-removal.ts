import { autoRemoveBackground, canvasToDataUrl, loadRaster } from './image-ops.ts'

export interface BackgroundRemovalAsset {
  /** Transparent PNG as a data URL. */
  image: string
  removedRatio: number
}

/** Guard against empty results and the matting helper's "nothing removable" signal. */
export function hasRemovableBackground(removedRatio: number): boolean {
  return Number.isFinite(removedRatio) && removedRatio > 0 && removedRatio <= 0.97
}

/**
 * Remove the border-connected backdrop entirely in the browser and return a
 * transparent PNG. Returns undefined when the image has no removable background
 * so callers can keep showing the untouched original.
 */
export async function removeBackgroundFromSrc(src: string): Promise<BackgroundRemovalAsset | undefined> {
  const source = await loadRaster(src, 0)
  const result = autoRemoveBackground(source)
  if (!hasRemovableBackground(result.removedRatio)) return undefined
  return { image: canvasToDataUrl(result.canvas), removedRatio: result.removedRatio }
}
