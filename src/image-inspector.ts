/**
 * AI image inspection: one vision-model call returns an aesthetic/QA score,
 * actionable issues and (optionally) OCR text. Pure parsing helpers live here
 * so the host route and tests share the same contract.
 */

export type ImageInspectMode = 'quality' | 'ocr' | 'both'

export interface ImageInspectIssue {
  /** Short human-readable issue, e.g. "手部指头数量异常". */
  text: string
  /** Optional severity. */
  severity?: 'low' | 'medium' | 'high'
}

export interface ImageInspectResult {
  /** 0–100 when the model supplied a score; null for OCR-only answers. */
  quality: number | null
  verdict: 'pass' | 'review' | 'fail' | 'unknown'
  issues: ImageInspectIssue[]
  /** Extracted on-image text, or '' when none. */
  ocrText: string
  summary: string
}

export const IMAGE_INSPECT_MODES: readonly ImageInspectMode[] = ['quality', 'ocr', 'both']

export function isImageInspectMode(value: unknown): value is ImageInspectMode {
  return typeof value === 'string' && (IMAGE_INSPECT_MODES as readonly string[]).includes(value)
}

function english(language: string | undefined): boolean {
  return language !== undefined && language !== '' && !language.startsWith('zh')
}

/** System prompt for one inspection mode. */
export function inspectSystemPrompt(language: string | undefined, mode: ImageInspectMode): string {
  if (english(language)) {
    const quality = mode === 'ocr'
      ? ''
      : ' Score visual quality 0–100 relative to the prompt (composition, anatomy, text rendering, artifacts) and give a verdict pass (≥80), review (60–79) or fail (<60). '
      const ocr = mode === 'quality'
        ? 'Also transcribe any clearly readable text into ocrText (empty when none).'
        : ' Transcribe every clearly readable piece of text in reading order into ocrText, preserving line breaks; empty when none.'
    return `You are a careful image inspector. ${quality}${ocr} Return ONLY one JSON object on one line with keys: {"quality": number|null, "verdict": "pass"|"review"|"fail", "issues": [{"text": string, "severity": "low"|"medium"|"high"}], "ocrText": string, "summary": string}. Never invent text that is not visible.`
  }
  const quality = mode === 'ocr'
    ? ''
    : '请结合提示词评估画面质量（0–100，含构图、解剖、文字渲染、伪影），并给出 verdict：pass（≥80）、review（60–79）、fail（<60）。'
  const ocr = mode === 'quality'
    ? '同时把画面中清晰可读的文字写入 ocrText（没有则为空字符串）。'
    : '按阅读顺序逐字提取画面中所有清晰可读的文字写入 ocrText，保留换行；没有则为空字符串。'
  return `你是严谨的图片检查助手。${quality}${ocr} 只返回一行 JSON：{"quality": number|null, "verdict": "pass"|"review"|"fail", "issues": [{"text": string, "severity": "low"|"medium"|"high"}], "ocrText": string, "summary": string}。不要编造画面中不存在的文字。`
}

/** Short user instruction accompanying the image. */
export function inspectUserPrompt(language: string | undefined, mode: ImageInspectMode, prompt?: string): string {
  const focus = english(language)
    ? mode === 'ocr' ? 'Extract all visible text.' : mode === 'quality' ? 'Check quality and issues.' : 'Check quality and extract all visible text.'
    : mode === 'ocr' ? '提取图片中的全部文字。' : mode === 'quality' ? '检查画面质量与问题。' : '检查画面质量并提取全部文字。'
  const context = (prompt ?? '').trim().slice(0, 3000)
  if (context === '') return focus
  return english(language) ? `${focus}\nGeneration prompt: ${context}` : `${focus}\n生成提示词：${context}`
}

function normalizeVerdict(value: unknown, quality: number | null): ImageInspectResult['verdict'] {
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase()
    if (key === 'pass' || key === 'review' || key === 'fail') return key
  }
  if (quality === null) return 'unknown'
  return quality >= 80 ? 'pass' : quality >= 60 ? 'review' : 'fail'
}

function normalizeIssues(value: unknown): ImageInspectIssue[] {
  if (!Array.isArray(value)) {
    if (typeof value === 'string' && value.trim() !== '') return [{ text: value.trim() }]
    return []
  }
  const issues: ImageInspectIssue[] = []
  for (const item of value.slice(0, 20)) {
    if (typeof item === 'string' && item.trim() !== '') issues.push({ text: item.trim() })
    else if (item !== null && typeof item === 'object') {
      const record = item as Record<string, unknown>
      const text = typeof record.text === 'string' ? record.text.trim() : typeof record.issue === 'string' ? record.issue.trim() : ''
      if (text === '') continue
      const severity = record.severity === 'low' || record.severity === 'medium' || record.severity === 'high' ? record.severity : undefined
      issues.push(severity === undefined ? { text } : { text, severity })
    }
  }
  return issues
}

/** Parse a model answer (JSON or plain OCR text) into the stable result shape. */
export function parseInspectAnswer(raw: string): ImageInspectResult {
  const text = raw.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(text)?.[1]?.trim() ?? text
  let parsed: unknown
  const start = fenced.indexOf('{')
  const end = fenced.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { parsed = JSON.parse(fenced.slice(start, end + 1)) } catch { parsed = undefined }
  }
  if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>
    const rawQuality = record.quality ?? record.score ?? record.rating
    let quality: number | null = null
    if (typeof rawQuality === 'number' && Number.isFinite(rawQuality)) quality = Math.max(0, Math.min(100, Math.round(rawQuality)))
    else if (typeof rawQuality === 'string') {
      const match = /-?\d+(?:\.\d+)?/u.exec(rawQuality)
      if (match !== null) quality = Math.max(0, Math.min(100, Math.round(Number(match[0]))))
    }
    const rawOcr = record.ocrText ?? record.ocr ?? record.text
    const ocrText = typeof rawOcr === 'string' ? rawOcr.trim() : ''
    const summary = typeof record.summary === 'string' ? record.summary.trim() : typeof record.feedback === 'string' ? record.feedback.trim() : ''
    return {
      quality,
      verdict: normalizeVerdict(record.verdict, quality),
      issues: normalizeIssues(record.issues),
      ocrText,
      summary,
    }
  }
  return {
    quality: null,
    verdict: 'unknown',
    issues: [],
    ocrText: text,
    summary: '',
  }
}
