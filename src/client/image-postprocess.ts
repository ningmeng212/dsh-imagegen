/**
 * Pure helpers for local export of generated images. The browser converts the
 * pixels with a canvas; everything that can be decided without touching the
 * DOM (format mapping, limits, output dimensions, names) lives here so it can
 * be unit-tested.
 */

export type ExportImageFormat = 'original' | 'png' | 'jpeg' | 'webp'

export const EXPORT_IMAGE_FORMATS: readonly ExportImageFormat[] = ['original', 'png', 'jpeg', 'webp']

export function clampExportQuality(value: number): number {
  if (!Number.isFinite(value)) return 0.92
  return Math.min(1, Math.max(0.1, Math.round(value * 100) / 100))
}

export function clampExportScale(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(4, Math.max(0.1, Math.round(value * 100) / 100))
}

export function exportMimeFor(format: ExportImageFormat, originalMime: string): string {
  switch (format) {
    case 'png': return 'image/png'
    case 'jpeg': return 'image/jpeg'
    case 'webp': return 'image/webp'
    default: return originalMime
  }
}

export function exportExtensionFor(mime: string): string {
  switch (mime.split(';')[0]!.trim().toLowerCase()) {
    case 'image/jpeg': return 'jpg'
    case 'image/webp': return 'webp'
    case 'image/gif': return 'gif'
    default: return 'png'
  }
}

export function scaledDimensions(width: number, height: number, scale: number): { width: number; height: number } {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1
  const factor = clampExportScale(scale)
  return {
    width: Math.max(1, Math.round(safeWidth * factor)),
    height: Math.max(1, Math.round(safeHeight * factor)),
  }
}

const UNSAFE_FILENAME = /[\\/:*?"<>|\u0000-\u001f]+/g

export function exportFilename(base: string, mime: string): string {
  const trimmed = base.trim().replace(UNSAFE_FILENAME, '-').replace(/\.+$/g, '').replace(/^\.+/g, '')
  const clean = trimmed === '' ? 'dsh-imagegen' : trimmed.slice(0, 80)
  return `${clean}.${exportExtensionFor(mime)}`
}
