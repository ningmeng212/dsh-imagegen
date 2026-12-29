/** Ecommerce listing manifest and CSV export helpers. Pure data transforms so
 *  the browser panel and unit tests share one definition. No platform API is
 *  called; exported rows are only a local hand-off for listing work. */

import { ecommercePlatformPreset } from './ecommerce-platforms.ts'

export interface EcommerceListingDraft {
  projectId?: string
  projectName?: string
  productName: string
  category?: string
  platform: string
  language: string
  customLanguage?: string
  size: string
  promptInfo?: string
}

export interface EcommerceListingImage {
  width?: number
  height?: number
}

export interface EcommerceListingItem {
  id?: string
  slotKey: string
  label?: string
  status: string
  model: string
  prompt: string
  error?: string
  images?: EcommerceListingImage[]
}

export type EcommerceComplianceWarning =
  | { code: 'missing-product' }
  | { code: 'no-images' }
  | { code: 'platform-size'; expected: string; actual: string }
  | { code: 'image-ratio'; slotLabel: string; expected: string; actual: string; index: number }

export interface EcommerceListingRow {
  fileName: string
  productName: string
  platform: string
  language: string
  targetSize: string
  slotKey: string
  slotLabel: string
  status: string
  model: string
  prompt: string
  error: string
  warnings: string[]
}

export const ECOMMERCE_LISTING_CSV_HEADER = [
  '文件名',
  '商品名称',
  '平台',
  '语言',
  '目标尺寸',
  '用途',
  '状态',
  '模型',
  '提示词',
  '错误',
  '合规提示',
] as const

/** Ratio from values like `3:4`; undefined for `auto` and malformed input. */
export function parseAspectRatio(value: string): number | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)\s*$/.exec(value)
  if (match === null) return undefined
  const width = Number(match[1])
  const height = Number(match[2])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return undefined
  return width / height
}

function slug(value: string, fallback: string): string {
  const trimmed = value.trim()
  if (trimmed === '') return fallback
  return trimmed.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || fallback
}

function effectiveLanguage(draft: EcommerceListingDraft): string {
  return draft.language === 'custom'
    ? (draft.customLanguage ?? '').trim() || 'custom'
    : draft.language
}

/** Compute portability checks without pretending to be a marketplace validator. */
export function ecommerceComplianceWarnings(
  draft: EcommerceListingDraft,
  items: readonly EcommerceListingItem[],
): EcommerceComplianceWarning[] {
  const warnings: EcommerceComplianceWarning[] = []
  if (draft.productName.trim() === '') warnings.push({ code: 'missing-product' })
  if (items.length === 0) warnings.push({ code: 'no-images' })
  const preset = ecommercePlatformPreset(draft.platform)
  if (preset !== undefined && draft.size !== preset.size) {
    warnings.push({ code: 'platform-size', expected: preset.size, actual: draft.size })
  }
  const target = parseAspectRatio(draft.size)
  if (target !== undefined) {
    for (const item of items) {
      const images = item.images ?? []
      images.forEach((image, index) => {
        if (image.width === undefined || image.height === undefined || image.height <= 0) return
        const actual = image.width / image.height
        if (Math.abs(actual - target) / target > 0.02) {
          warnings.push({
            code: 'image-ratio',
            slotLabel: item.label ?? item.slotKey,
            expected: draft.size,
            actual: `${image.width}x${image.height}`,
            index: index + 1,
          })
        }
      })
    }
  }
  return warnings
}

/** Default warning wording (used by tests and non-UI callers). */
export function defaultEcommerceWarningText(warning: EcommerceComplianceWarning): string {
  switch (warning.code) {
    case 'missing-product': return '商品名称为空'
    case 'no-images': return '还没有图片'
    case 'platform-size': return `目标尺寸 ${warning.actual} 与平台推荐 ${warning.expected} 不一致`
    case 'image-ratio': return `${warning.slotLabel} 第 ${warning.index} 张实际比例与目标 ${warning.expected} 不一致（${warning.actual}）`
  }
}

/** Flatten tasks to one row per generated image (or one status row when empty). */
export function buildEcommerceListingRows(
  draft: EcommerceListingDraft,
  items: readonly EcommerceListingItem[],
  formatWarning: (warning: EcommerceComplianceWarning) => string = defaultEcommerceWarningText,
): EcommerceListingRow[] {
  const productSlug = slug(draft.productName || draft.projectName || '', 'product')
  const allWarnings = ecommerceComplianceWarnings(draft, items)
  const formatGlobals = allWarnings
    .filter(warning => warning.code === 'missing-product' || warning.code === 'platform-size')
    .map(formatWarning)
  const rows: EcommerceListingRow[] = []
  for (const item of items) {
    const slotSlug = slug(item.slotKey || item.label || '', 'image')
    const images = item.images !== undefined && item.images.length > 0 ? item.images : [undefined]
    images.forEach((_image, index) => {
      const rowWarnings = ecommerceComplianceWarnings(draft, [item])
        .filter(warning => warning.code === 'image-ratio')
        .map(formatWarning)
      const suffix = images.length > 1 || index > 0 ? `-${index + 1}` : ''
      rows.push({
        fileName: item.status === 'completed' ? `${productSlug}-${slotSlug}${suffix}.png` : '',
        productName: draft.productName,
        platform: draft.platform,
        language: effectiveLanguage(draft),
        targetSize: draft.size,
        slotKey: item.slotKey,
        slotLabel: item.label ?? item.slotKey,
        status: item.status,
        model: item.model,
        prompt: item.prompt,
        error: item.error ?? '',
        warnings: [...formatGlobals, ...rowWarnings],
      })
    })
  }
  // No items at all still needs a visible warning row in the export.
  if (rows.length === 0) {
    const noImages = allWarnings
      .filter(warning => warning.code === 'no-images')
      .map(formatWarning)
    rows.push({
      fileName: '',
      productName: draft.productName,
      platform: draft.platform,
      language: effectiveLanguage(draft),
      targetSize: draft.size,
      slotKey: '',
      slotLabel: '',
      status: 'empty',
      model: '',
      prompt: '',
      error: '',
      warnings: [...formatGlobals, ...noImages],
    })
  }
  return rows
}

function csvCell(value: string): string {
  const normalized = value.replace(/\r\n?/g, '\n')
  return `"${normalized.replace(/"/g, '""')}"`
}

/** UTF-8 BOM + CRLF so the file opens cleanly in Excel on phones. */
export function buildEcommerceListingCsv(rows: readonly EcommerceListingRow[]): string {
  const lines = [
    ECOMMERCE_LISTING_CSV_HEADER.map(csvCell).join(','),
    ...rows.map(row => [
      row.fileName,
      row.productName,
      row.platform,
      row.language,
      row.targetSize,
      row.slotLabel,
      row.status,
      row.model,
      row.prompt,
      row.error,
      row.warnings.join('; '),
    ].map(csvCell).join(',')),
  ]
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

export function ecommerceProductSlug(draft: EcommerceListingDraft): string {
  return slug(draft.productName || draft.projectName || 'set', 'set')
}

export function ecommerceListingCsvFileName(draft: EcommerceListingDraft, date = new Date()): string {
  const day = date.toISOString().slice(0, 10)
  return `dsh-listing-${ecommerceProductSlug(draft)}-${day}.csv`
}

export function ecommerceManifestFileName(draft: EcommerceListingDraft): string {
  return `dsh-product-set-${ecommerceProductSlug(draft)}.json`
}

export function buildEcommerceManifest(
  draft: EcommerceListingDraft,
  items: readonly EcommerceListingItem[],
  rows: readonly EcommerceListingRow[],
  generatedAt = new Date().toISOString(),
): Record<string, unknown> {
  const warnings = ecommerceComplianceWarnings(draft, items)
  const language = effectiveLanguage(draft)
  return {
    manifestVersion: 2,
    generatedAt,
    project: {
      id: draft.projectId ?? null,
      name: draft.projectName || draft.productName,
      productName: draft.productName,
      category: draft.category ?? '',
      platform: draft.platform,
      language,
      size: draft.size,
      promptInfo: draft.promptInfo ?? '',
    },
    listing: {
      fileName: rows.find(row => row.fileName !== '')?.fileName ?? '',
      imageCount: rows.filter(row => row.fileName !== '').length,
      completedCount: items.filter(item => item.status === 'completed').length,
      totalCount: items.length,
      content: rows,
    },
    compliance: {
      ok: warnings.length === 0,
      warnings,
    },
    images: items.map(item => ({
      slotKey: item.slotKey,
      slotLabel: item.label ?? item.slotKey,
      status: item.status,
      model: item.model,
      prompt: item.prompt,
      error: item.error ?? '',
      images: item.images ?? [],
    })),
  }
}
