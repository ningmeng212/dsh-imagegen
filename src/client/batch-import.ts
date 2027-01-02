/**
 * Parse a CSV/TSV prompt list into batch generation rows.
 *
 * The importer is intentionally forgiving: it accepts comma, tab or semicolon
 * delimiters, an optional header row (English or Chinese aliases), quoted
 * fields with embedded newlines, and blank lines. Readers from spreadsheet
 * apps usually paste export files with a UTF-8 BOM; that is stripped too.
 */

export const MAX_BATCH_ROWS = 32
export const MAX_BATCH_EXPANDED_OUTPUTS = 32

export interface BatchRow {
  /** Prompt text for this row. */
  prompt: string
  /** Aspect ratio, or 'auto' when absent. */
  size: string
  /** Clarity tier, or '' when the panel default should apply. */
  quality: string
  /** Number of images for this row (1–4). */
  n: number
  /** Optional per-row model alias; empty means the panel's selected model. */
  model: string
  /** Source line (1-based) for error messages. */
  line: number
}

export interface BatchParseResult {
  rows: BatchRow[]
  /** Non-fatal issues that skipped a row (already counted in rows). */
  errors: string[]
  /** True when parsing stopped at MAX_BATCH_ROWS. */
  truncated: boolean
}

type ColumnKey = 'prompt' | 'size' | 'quality' | 'n' | 'model'

const HEADER_ALIASES: Record<ColumnKey, readonly string[]> = {
  prompt: ['prompt', 'prompts', 'text', 'description', '提示词', '描述', '文本'],
  size: ['size', 'ratio', 'aspect', 'aspect ratio', '画幅', '尺寸', '比例'],
  quality: ['quality', 'clarity', '清晰度', '质量', '清晰'],
  n: ['n', 'count', 'num', '数量', '张数', '张'],
  model: ['model', '模型'],
}

const QUALITY_ALIASES: Record<string, string> = {
  '': '',
  auto: 'auto',
  '1k': '1k',
  '2k': '2k',
  '4k': '4k',
  '8k': '8k',
}

/** Split one line or document into fields, honoring double-quote escaping. */
export function parseDelimitedRecords(text: string, delimiter?: string): string[][] {
  const source = text.replace(/^\uFEFF/u, '')
  const detected = delimiter ?? detectDelimiter(source)
  const records: string[][] = []
  let record: string[] = []
  let field = ''
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') { field += '"'; index += 1 }
        else quoted = false
      } else field += char
      continue
    }
    if (char === '"' && field === '') { quoted = true; continue }
    if (char === detected) { record.push(field); field = ''; continue }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1
      record.push(field)
      field = ''
      if (record.some(cell => cell.trim() !== '')) records.push(record)
      record = []
      continue
    }
    field += char
  }
  record.push(field)
  if (record.some(cell => cell.trim() !== '')) records.push(record)
  return records
}

function detectDelimiter(text: string): string {
  const firstLine = text.replace(/^\uFEFF/u, '').split(/\r?\n/u, 1)[0] ?? ''
  const counts: Array<[string, number]> = [
    ['\t', (firstLine.match(/\t/gu) ?? []).length],
    [',', (firstLine.match(/,/gu) ?? []).length],
    [';', (firstLine.match(/;/gu) ?? []).length],
  ]
  counts.sort((a, b) => b[1] - a[1])
  return counts[0]![1] > 0 ? counts[0]![0] : ','
}

function normalizeHeader(cell: string): string {
  return cell.trim().toLowerCase().replace(/[_-]+/gu, ' ').replace(/\s+/gu, ' ')
}

function headerKey(cell: string): ColumnKey | undefined {
  const normalized = normalizeHeader(cell)
  for (const [key, aliases] of Object.entries(HEADER_ALIASES) as Array<[ColumnKey, readonly string[]]>) {
    if (aliases.some(alias => normalizeHeader(alias) === normalized)) return key
  }
  return undefined
}

function normalizeQuality(value: string): string {
  const key = value.trim().toLowerCase()
  return QUALITY_ALIASES[key] ?? key
}

function parseRow(fields: string[], columns: Record<ColumnKey, number>, line: number): { row?: BatchRow; error?: string } {
  const at = (key: ColumnKey): string => {
    const index = columns[key]
    return index >= 0 && index < fields.length ? fields[index]!.trim() : ''
  }
  const prompt = at('prompt')
  if (prompt === '') return {}
  const quality = normalizeQuality(at('quality'))
  const nText = at('n')
  const n = nText === '' ? 1 : Number.parseInt(nText, 10)
  if (!Number.isFinite(n) || n < 1 || n > 4) return { error: `第 ${line} 行：数量须为 1–4 的整数` }
  const validSizes = /^(auto|\d{1,3}:\d{1,3})$/iu
  const size = at('size').replace(/\s+/gu, '').replace(/[×xX]/gu, ':')
  if (size !== '' && !validSizes.test(size)) return { error: `第 ${line} 行：画幅须为 auto 或宽:高（如 16:9）` }
  if (quality !== '' && quality !== 'auto' && !/^[1-8]k$/u.test(quality) && quality !== 'low' && quality !== 'medium' && quality !== 'high' && quality !== 'xhigh' && quality !== 'max') {
    return { error: `第 ${line} 行：无法识别的清晰度「${at('quality')}」` }
  }
  return { row: { prompt, size: size === '' ? 'auto' : size, quality, n, model: at('model'), line } }
}

/** Parse a CSV/TSV batch of prompts. Headerless files use prompt,size,quality,n,model order. */
export function parseBatchRows(text: string): BatchParseResult {
  const records = parseDelimitedRecords(text)
  const errors: string[] = []
  const rows: BatchRow[] = []
  if (records.length === 0) return { rows, errors, truncated: false }
  let firstData = 0
  const firstRow = records[0]!.map(cell => cell.trim())
  const hasHeader = firstRow.some(cell => headerKey(cell) !== undefined) && headerKey(firstRow[0] ?? '') !== undefined
  const columns: Record<ColumnKey, number> = { prompt: 0, size: 1, quality: 2, n: 3, model: 4 }
  if (hasHeader) {
    firstData = 1
    for (const key of Object.keys(columns) as ColumnKey[]) columns[key] = -1
    firstRow.forEach((cell, index) => {
      const key = headerKey(cell)
      if (key !== undefined && columns[key] < 0) columns[key] = index
    })
    if (columns.prompt < 0) columns.prompt = 0
  }
  let truncated = false
  for (let index = firstData; index < records.length; index += 1) {
    const fields = records[index]!
    const rowNumber = index + 1
    const parsed = parseRow(fields, columns, rowNumber)
    if (parsed.error !== undefined) { errors.push(parsed.error); continue }
    if (parsed.row === undefined) continue
    if (rows.length >= MAX_BATCH_ROWS) { truncated = true; break }
    rows.push(parsed.row)
  }
  return { rows, errors, truncated }
}

/** Total image outputs across rows, used to enforce the per-run budget. */
export function batchOutputCount(rows: readonly BatchRow[], modelsPerRow = 1): number {
  return rows.reduce((sum, row) => sum + row.n * Math.max(1, modelsPerRow), 0)
}
