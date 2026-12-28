import type { GeneratedImage } from '../protocol.ts'
import { canvasToDataUrl, loadRaster } from './image-ops.ts'

/** Pixelate every masked block. A mask alpha below 128 marks pixels to redact. */
export function redactPixels(
  pixels: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  blockSize = 16,
): Uint8ClampedArray {
  if (width <= 0 || height <= 0) throw new Error('Image has no pixels')
  if (pixels.length !== width * height * 4 || mask.length !== pixels.length) throw new Error('Mask does not match the image')
  const output = new Uint8ClampedArray(pixels)
  const size = Math.max(1, Math.floor(blockSize))
  for (let top = 0; top < height; top += size) {
    for (let left = 0; left < width; left += size) {
      const indices: number[] = []
      let red = 0
      let green = 0
      let blue = 0
      let alpha = 0
      const right = Math.min(width, left + size)
      const bottom = Math.min(height, top + size)
      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          const offset = (y * width + x) * 4
          if (mask[offset + 3]! >= 128) continue
          indices.push(offset)
          red += pixels[offset]!
          green += pixels[offset + 1]!
          blue += pixels[offset + 2]!
          alpha += pixels[offset + 3]!
        }
      }
      if (indices.length === 0) continue
      const count = indices.length
      const average = [Math.round(red / count), Math.round(green / count), Math.round(blue / count), Math.round(alpha / count)]
      for (const offset of indices) {
        output[offset] = average[0]!
        output[offset + 1] = average[1]!
        output[offset + 2] = average[2]!
        output[offset + 3] = average[3]!
      }
    }
  }
  return output
}

/**
 * Redact a generated image in the browser without uploading the mask or the
 * pixels. Returns a PNG data URL and the original pixel dimensions.
 */
export async function redactImageWithMask(src: string, maskSrc: string): Promise<{ dataUrl: string; width: number; height: number }> {
  const source = await loadRaster(src, 0)
  const mask = await loadRaster(maskSrc, 0)
  if (mask.width !== source.width || mask.height !== source.height) throw new Error('Mask dimensions do not match the image')
  const context = source.getContext('2d', { willReadFrequently: true })
  const maskContext = mask.getContext('2d', { willReadFrequently: true })
  if (context === null || maskContext === null) throw new Error('Canvas 2D is unavailable')
  const image = context.getImageData(0, 0, source.width, source.height)
  const maskData = maskContext.getImageData(0, 0, source.width, source.height).data
  const block = Math.max(8, Math.round(Math.min(source.width, source.height) / 64))
  const redacted = redactPixels(image.data, maskData, source.width, source.height, block)
  context.putImageData(new ImageData(redacted, source.width, source.height), 0, 0)
  return { dataUrl: canvasToDataUrl(source), width: source.width, height: source.height }
}

/** Convert a redacted PNG data URL into a previewable image record. */
export function redactedImage(dataUrl: string, width: number, height: number): GeneratedImage {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:image/') || comma < 0) throw new Error('Redacted image is invalid')
  return { b64: dataUrl.slice(comma + 1), mime: 'image/png', width, height }
}
