/**
 * Storyboard workbench: turn a pasted script or shot list into a bounded set
 * of editable shots (title, description, camera, duration, prompt) and export
 * helpers. Pure browser-side helpers so the host stays untouched.
 */

export const MAX_STORYBOARD_SHOTS = 24
export const STORYBOARD_TEXT_LIMIT = 20000
const SHOT_DESCRIPTION_LIMIT = 800
const SHOT_TITLE_LIMIT = 80
const PROMPT_TEXT_LIMIT = 1200

export type StoryboardCamera = 'wide' | 'medium' | 'close' | 'over-shoulder' | 'aerial' | 'low-angle'
export const STORYBOARD_CAMERAS: readonly StoryboardCamera[] = ['wide', 'medium', 'close', 'over-shoulder', 'aerial', 'low-angle']

export type StoryboardStyle = 'cinematic' | 'anime' | 'realistic' | 'watercolor' | 'ink'
export const STORYBOARD_STYLES: readonly StoryboardStyle[] = ['cinematic', 'anime', 'realistic', 'watercolor', 'ink']

export interface StoryboardShot {
  title: string
  description: string
  prompt: string
  duration: number
  camera: StoryboardCamera
}

export interface StoryboardPlan {
  title: string
  shots: StoryboardShot[]
  truncated: boolean
}

export const STORYBOARD_CAMERA_LABELS: Record<StoryboardCamera, string> = {
  wide: 'wide shot（广角全景）',
  medium: 'medium shot（中景）',
  close: 'close-up（特写）',
  'over-shoulder': 'over-the-shoulder shot（过肩镜头）',
  aerial: 'aerial view（俯瞰航拍）',
  'low-angle': 'low-angle shot（低角度仰拍）',
}

export const STORYBOARD_STYLE_LABELS: Record<StoryboardStyle, string> = {
  cinematic: 'cinematic film still（电影感实拍）',
  anime: 'anime cel shading（日系动画）',
  realistic: 'photorealistic（写实摄影）',
  watercolor: 'watercolor illustration（水彩插画）',
  ink: 'ink wash painting（水墨风格）',
}

export const STORYBOARD_DURATION_MIN = 1
export const STORYBOARD_DURATION_MAX = 30
export const STORYBOARD_DURATION_DEFAULT = 3

function isStoryboardCamera(value: unknown): value is StoryboardCamera {
  return typeof value === 'string' && (STORYBOARD_CAMERAS as readonly string[]).includes(value)
}

function isStoryboardStyle(value: unknown): value is StoryboardStyle {
  return typeof value === 'string' && (STORYBOARD_STYLES as readonly string[]).includes(value)
}

export function normalizeStoryboardCamera(value: unknown): StoryboardCamera {
  return isStoryboardCamera(value) ? value : 'wide'
}

export function normalizeStoryboardStyle(value: unknown): StoryboardStyle {
  return isStoryboardStyle(value) ? value : 'cinematic'
}

export function normalizeStoryboardDuration(value: unknown): number {
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : Number.NaN
  if (!Number.isFinite(numeric)) return STORYBOARD_DURATION_DEFAULT
  return Math.min(STORYBOARD_DURATION_MAX, Math.max(STORYBOARD_DURATION_MIN, Math.round(numeric)))
}

function detectCamera(text: string): StoryboardCamera {
  const lower = text.toLowerCase()
  if (/过肩|over[- ]?the[- ]?shoulder/.test(lower)) return 'over-shoulder'
  if (/航拍|俯瞰|aerial|bird'?s[- ]?eye|drone/.test(lower)) return 'aerial'
  if (/仰拍|低角度|low[- ]?angle/.test(lower)) return 'low-angle'
  if (/特写|大特写|close[- ]?up|extreme close/.test(lower)) return 'close'
  if (/中景|半身|medium shot/.test(lower)) return 'medium'
  if (/全景|远景|大远景|wide shot|long shot|establishing/.test(lower)) return 'wide'
  return 'wide'
}

function detectDuration(text: string): number {
  const match = /(\d+(?:\.\d+)?)\s*(?:s|秒)\b|（\s*(\d+(?:\.\d+)?)\s*(?:s|秒)\s*）|(\d+(?:\.\d+)?)\s*(?:s|秒)(?:\s|$|[|｜，,；;])/i.exec(text)
  const raw = match?.[1] ?? match?.[2] ?? match?.[3]
  return raw === undefined ? STORYBOARD_DURATION_DEFAULT : normalizeStoryboardDuration(raw)
}

function stripMarkers(line: string): string {
  return line.replace(/^\s*(?:[-*•]\s*)?(?:镜头|分镜|shot|scene|场景)?\s*\d*\s*[.、:：)\]]?\s*/i, '').trim()
}

export function buildStoryboardPrompt(
  title: string,
  shot: Pick<StoryboardShot, 'title' | 'description' | 'camera'>,
  style: StoryboardStyle,
  index: number,
  total: number,
): string {
  const cleanTitle = title.trim().slice(0, SHOT_TITLE_LIMIT) || '故事板'
  const description = shot.description.trim().slice(0, SHOT_DESCRIPTION_LIMIT)
  const cameraLabel = STORYBOARD_CAMERA_LABELS[normalizeStoryboardCamera(shot.camera)]
  const styleLabel = STORYBOARD_STYLE_LABELS[normalizeStoryboardStyle(style)]
  const heading = shot.title.trim().slice(0, SHOT_TITLE_LIMIT) || `镜头 ${index + 1}`
  const body = description === '' ? heading : description
  return `为故事板《${cleanTitle}》创作第 ${index + 1}/${total} 个分镜画面（${heading}）。镜头：${cameraLabel}。画面内容：${body}。整体风格：${styleLabel}。要求：构图清晰、主体明确、画面保持连贯的空间与光线；不要添加字幕、对白文字、标志或水印。`.slice(0, PROMPT_TEXT_LIMIT)
}

function splitShotChunks(text: string): string[] {
  const lines = text.split('\n')
  const markerPattern = /^\s*(?:[-*•]\s*)?(?:镜头|分镜|shot|scene|场景)\s*\d*\s*[.、:：)\]]?/i
  const numberedPattern = /^\s*\d+\s*[.、:：)]\s*/
  const hasMarkers = lines.some(line => markerPattern.test(line) || numberedPattern.test(line))
  if (hasMarkers) {
    const chunks: string[] = []
    let current: string[] = []
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed !== '' && (markerPattern.test(line) || numberedPattern.test(line))) {
        if (current.length > 0) chunks.push(current.join('\n'))
        current = [trimmed]
      } else if (current.length > 0 || trimmed !== '') {
        current.push(line)
      }
    }
    if (current.length > 0) chunks.push(current.join('\n'))
    return chunks.map(chunk => chunk.trim()).filter(chunk => chunk !== '')
  }
  return text.split(/\n\s*\n/).map(chunk => chunk.trim()).filter(chunk => chunk !== '')
}

function makeShot(chunk: string, index: number, total: number, title: string, style: StoryboardStyle): StoryboardShot {
  const lines = chunk.split('\n').map(line => line.trim()).filter(line => line !== '')
  const first = lines[0] ?? ''
  const rest = lines.slice(1).join('\n').trim()
  const hasDescription = rest !== ''
  let shotTitle = hasDescription ? stripMarkers(first) || `镜头 ${index + 1}` : `镜头 ${index + 1}`
  let description = hasDescription ? rest : first
  // A single-line shot like "雨夜街道 | 4s | 全景" keeps metadata in description.
  shotTitle = shotTitle.slice(0, SHOT_TITLE_LIMIT)
  description = description.slice(0, SHOT_DESCRIPTION_LIMIT)
  const combined = `${shotTitle}\n${description}`
  const camera = detectCamera(combined)
  const duration = detectDuration(combined)
  const prompt = buildStoryboardPrompt(title, { title: shotTitle, description, camera }, style, index, total)
  return { title: shotTitle, description, prompt, duration, camera }
}

/**
 * Parse pasted script / shot list into shots. Supports blank-line separated
 * paragraphs and lines headed by 镜头N / Shot N / numbered lists.
 */
export function parseStoryboard(raw: string, style: StoryboardStyle = 'cinematic'): StoryboardPlan {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  const limited = normalized.length > STORYBOARD_TEXT_LIMIT ? normalized.slice(0, STORYBOARD_TEXT_LIMIT) : normalized
  if (limited === '') return { title: '', shots: [], truncated: false }
  const lines = limited.split('\n')
  let title = ''
  let bodyStart = 0
  const firstIndex = lines.findIndex(line => line.trim() !== '')
  const headingMatch = firstIndex >= 0 ? /^#\s+(.+?)\s*#*\s*$/.exec(lines[firstIndex] ?? '') : null
  if (headingMatch !== null) {
    title = headingMatch[1]?.replace(/[*_`~]/g, '').trim().slice(0, SHOT_TITLE_LIMIT) ?? ''
    bodyStart = firstIndex + 1
  }
  const body = lines.slice(bodyStart).join('\n').trim()
  const planTitle = title === '' ? '未命名故事板' : title
  const chunks = splitShotChunks(body === '' ? limited : body)
  const truncatedByLength = normalized.length > STORYBOARD_TEXT_LIMIT
  const truncatedByCount = chunks.length > MAX_STORYBOARD_SHOTS
  const kept = chunks.slice(0, MAX_STORYBOARD_SHOTS)
  const shots = kept.map((chunk, index) => makeShot(chunk, index, kept.length, planTitle, normalizeStoryboardStyle(style)))
  return { title: planTitle, shots, truncated: truncatedByLength || truncatedByCount }
}

/** Rebuild one shot's prompt after the user edits its fields or global style. */
export function refreshStoryboardPrompt(title: string, shot: StoryboardShot, style: StoryboardStyle, index: number, total: number): StoryboardShot {
  return {
    ...shot,
    camera: normalizeStoryboardCamera(shot.camera),
    duration: normalizeStoryboardDuration(shot.duration),
    prompt: buildStoryboardPrompt(title, shot, style, index, total),
  }
}

export function rebuildStoryboardPrompts(title: string, shots: StoryboardShot[], style: StoryboardStyle): StoryboardShot[] {
  return shots.map((shot, index) => refreshStoryboardPrompt(title, shot, style, index, shots.length))
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
}

/** Markdown shot list exported beside the generated storyboard images. */
export function storyboardMarkdown(title: string, shots: StoryboardShot[]): string {
  const lines = [`# 故事板：${title === '' ? '未命名故事板' : title}`, '', '| # | 镜头 | 景别 | 时长 | 画面描述 |', '| --- | --- | --- | --- | --- |']
  shots.forEach((shot, index) => {
    const camera = STORYBOARD_CAMERAS.includes(shot.camera) ? shot.camera : 'wide'
    lines.push(`| ${index + 1} | ${markdownCell(shot.title)} | ${camera} | ${normalizeStoryboardDuration(shot.duration)}s | ${markdownCell(storyboardShotDescriptionForExport(shot))} |`)
  })
  return lines.join('\n')
}

export function storyboardShotDescriptionForExport(shot: StoryboardShot): string {
  const match = /画面内容：(.+?)。整体风格：/.exec(shot.prompt)
  return (match?.[1] ?? shot.description ?? '').trim()
}

/** Compact JSON record for the ZIP export. */
export function storyboardExportJson(title: string, shots: StoryboardShot[]): string {
  return JSON.stringify({ title, shots }, null, 2)
}

export function storyboardFileBase(shot: StoryboardShot, index: number): string {
  const safe = shot.title.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return `${String(index + 1).padStart(2, '0')}-${safe === '' ? 'shot' : safe}`
}
