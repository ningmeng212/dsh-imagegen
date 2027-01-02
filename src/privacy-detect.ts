/**
 * Automatic privacy redaction: one vision-model call returns normalized
 * rectangles for faces, ID cards, license plates and sensitive text. Pure
 * parsing helpers live here so the host route, client and tests share the
 * same contract.
 */

export const PRIVACY_CATEGORIES = ['face', 'id-card', 'license-plate', 'sensitive-text', 'other'] as const
export type PrivacyCategory = (typeof PRIVACY_CATEGORIES)[number]

export interface PrivacyRegion {
  /** Left edge as a 0–1 fraction of the image width. */
  x: number
  /** Top edge as a 0–1 fraction of the image height. */
  y: number
  /** Width as a 0–1 fraction of the image width. */
  width: number
  /** Height as a 0–1 fraction of the image height. */
  height: number
  /** Short human-readable label, e.g. "车牌". */
  label: string
  category: PrivacyCategory
}

export interface PrivacyDetectResult {
  regions: PrivacyRegion[]
}

/** Smallest region we keep; anything thinner is almost certainly noise. */
export const PRIVACY_MIN_REGION = 0.01
/** Upper bound so a hallucinating model cannot flood the overlay. */
export const PRIVACY_MAX_REGIONS = 40

function isEnglish(language: string | undefined): boolean {
  return language !== undefined && language !== '' && !language.startsWith('zh')
}

/** System prompt asking for normalized boxes plus short labels. */
export function privacyDetectSystemPrompt(language: string | undefined): string {
  if (isEnglish(language)) {
    return 'You are a privacy redaction assistant. Find every part of the image that should be redacted: faces, ID cards and documents, license plates, phone numbers, addresses, names, account numbers and other text or details that identify a person. Return ONLY one JSON object on one line: {"regions":[{"x":0.12,"y":0.2,"width":0.3,"height":0.4,"label":"face","category":"face|id-card|license-plate|sensitive-text|other"}]}. Coordinates are normalized 0–1 fractions measured from the top-left corner of the whole image. Keep boxes tight around each item; omit non-sensitive text; when nothing needs redacting return {"regions":[]}.'
  }
  return '你是隐私信息识别助手。请找出画面中所有需要打码的隐私内容：人脸、证件与单据、车牌、手机号、地址、姓名、账号以及其他可识别个人身份的敏感文字或细节。只返回一行 JSON：{"regions":[{"x":0.12,"y":0.2,"width":0.3,"height":0.4,"label":"简短名称","category":"face|id-card|license-plate|sensitive-text|other"}]}。坐标是相对整张图片左上角的 0–1 归一化比例；每个框尽量贴合目标；普通文字不要框；没有需要打码的内容时返回 {"regions":[]}。'
}

/** Short user instruction accompanying the image. */
export function privacyDetectUserPrompt(language: string | undefined, hint?: string): string {
  const base = isEnglish(language)
    ? 'Detect privacy regions in this image and return their redaction boxes as JSON.'
    : '请检测这张图片中的隐私区域，并用 JSON 返回打码框。'
  const extra = (hint ?? '').trim().slice(0, 500)
  if (extra === '') return base
  return isEnglish(language) ? `${base}\nExtra focus: ${extra}` : `${base}\n额外关注：${extra}`
}

function normalizeCategory(value: unknown, label: string): PrivacyCategory {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if ((PRIVACY_CATEGORIES as readonly string[]).includes(raw)) return raw as PrivacyCategory
  const text = `${raw} ${label}`.toLowerCase()
  if (/face|人脸|面部|头像|portrait|head/.test(text)) return 'face'
  if (/id[-\s_]?card|license|passport|document|身份证|证件|护照|单据|驾驶证/.test(text)) return 'id-card'
  if (/plate|车牌|号牌|licence/.test(text)) return 'license-plate'
  if (/text|文字|号码|手机号|电话|地址|姓名|name|phone|email|address|account|卡号/.test(text)) return 'sensitive-text'
  return 'other'
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function clampRegion(
  x: number, y: number, width: number, height: number,
  label: string, category: PrivacyCategory,
): PrivacyRegion | undefined {
  if (![x, y, width, height].every(Number.isFinite)) return undefined
  let left = clamp01(x)
  let top = clamp01(y)
  const right = clamp01(x + width)
  const bottom = clamp01(y + height)
  let w = right - left
  let h = bottom - top
  if (w <= 0 || h <= 0) return undefined
  if (w < PRIVACY_MIN_REGION) {
    const cx = (left + right) / 2
    left = clamp01(cx - PRIVACY_MIN_REGION / 2)
    w = Math.min(PRIVACY_MIN_REGION, 1 - left)
  }
  if (h < PRIVACY_MIN_REGION) {
    const cy = (top + bottom) / 2
    top = clamp01(cy - PRIVACY_MIN_REGION / 2)
    h = Math.min(PRIVACY_MIN_REGION, 1 - top)
  }
  return finalize(left, top, w, h, label, category)
}

function roundCoord(value: number): number {
  return Math.round(value * 1e6) / 1e6
}

function finalize(x: number, y: number, width: number, height: number, label: string, category: PrivacyCategory): PrivacyRegion | undefined {
  if (width < PRIVACY_MIN_REGION || height < PRIVACY_MIN_REGION) return undefined
  const trimmedLabel = label.trim().slice(0, 40)
  return { x: roundCoord(x), y: roundCoord(y), width: roundCoord(width), height: roundCoord(height), label: trimmedLabel === '' ? category : trimmedLabel, category }
}

function overlapRatio(a: PrivacyRegion, b: PrivacyRegion): number {
  const left = Math.max(a.x, b.x)
  const top = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  if (right <= left || bottom <= top) return 0
  const intersection = (right - left) * (bottom - top)
  const smaller = Math.min(a.width * a.height, b.width * b.height)
  return smaller <= 0 ? 0 : intersection / smaller
}

function readBox(record: Record<string, unknown>, label: string): { x: number; y: number; width: number; height: number } | undefined {
  const numeric = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : undefined
  // Gemini-style 2D boxes: [ymin, xmin, ymax, xmax] on a 0–1000 scale.
  const box2d = record.box_2d ?? record.box2d ?? record.box_2D
  if (Array.isArray(box2d) && box2d.length === 4) {
    const values = box2d.map(numeric)
    if (values.every((value): value is number => value !== undefined)) {
      const [ymin, xmin, ymax, xmax] = values
      const scale = Math.max(ymin!, xmin!, ymax!, xmax!) > 1 ? 1000 : 1
      return {
        x: Math.min(xmin!, xmax!) / scale,
        y: Math.min(ymin!, ymax!) / scale,
        width: Math.abs(xmax! - xmin!) / scale,
        height: Math.abs(ymax! - ymin!) / scale,
      }
    }
  }
  // Corner-based boxes.
  const left = numeric(record.x0 ?? record.left ?? record.x1)
  const top = numeric(record.y0 ?? record.top ?? record.y1)
  const right = numeric(record.x1 ?? record.right)
  const bottom = numeric(record.y1 ?? record.bottom)
  if (left !== undefined && top !== undefined && right !== undefined && bottom !== undefined && record.x === undefined) {
    const max = Math.max(Math.abs(left), Math.abs(top), Math.abs(right), Math.abs(bottom))
    const scale = max > 1 ? 100 : 1
    return { x: Math.min(left, right) / scale, y: Math.min(top, bottom) / scale, width: Math.abs(right - left) / scale, height: Math.abs(bottom - top) / scale }
  }
  const rawX = numeric(record.x)
  const rawY = numeric(record.y)
  const rawW = numeric(record.width ?? record.w)
  const rawH = numeric(record.height ?? record.h)
  if (rawX === undefined || rawY === undefined || rawW === undefined || rawH === undefined) return undefined
  const max = Math.max(Math.abs(rawX), Math.abs(rawY), Math.abs(rawW), Math.abs(rawH), Math.abs(rawX + rawW), Math.abs(rawY + rawH))
  const scale = max > 1 ? 100 : 1
  return { x: rawX / scale, y: rawY / scale, width: rawW / scale, height: rawH / scale }
}

function extractCandidates(raw: string): unknown[] {
  const text = raw.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(text)?.[1]?.trim() ?? text
  let parsed: unknown
  try { parsed = JSON.parse(fenced) } catch {
    const start = fenced.indexOf('{')
    const arrayStart = fenced.indexOf('[')
    const open = start < 0 ? arrayStart : arrayStart < 0 ? start : Math.min(start, arrayStart)
    if (open >= 0) {
      const close = fenced.lastIndexOf(open === start ? '}' : ']')
      if (close > open) {
        try { parsed = JSON.parse(fenced.slice(open, close + 1)) } catch { parsed = undefined }
      }
    }
  }
  if (Array.isArray(parsed)) return parsed
  if (parsed !== null && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>
    if (Array.isArray(record.regions)) return record.regions
    if (Array.isArray(record.boxes)) return record.boxes
    if (Array.isArray(record.areas)) return record.areas
    return [record]
  }
  return []
}

/** Parse a vision-model answer (JSON, fenced JSON or a JSON list) into boxes. */
export function parsePrivacyDetectAnswer(raw: string): PrivacyDetectResult {
  const candidates = extractCandidates(raw)
  const regions: PrivacyRegion[] = []
  for (const item of candidates) {
    if (regions.length >= PRIVACY_MAX_REGIONS) break
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    const labelRaw = record.label ?? record.name ?? record.text ?? record.category ?? record.type ?? ''
    const label = typeof labelRaw === 'string' ? labelRaw : String(labelRaw)
    const category = normalizeCategory(record.category ?? record.type ?? record.label, label)
    const box = readBox(record, label)
    if (box === undefined) continue
    const region = clampRegion(box.x, box.y, box.width, box.height, label === '' ? category : label, category)
    if (region === undefined) continue
    if (regions.some(existing => overlapRatio(existing, region) > 0.85)) continue
    regions.push(region)
  }
  return { regions }
}
