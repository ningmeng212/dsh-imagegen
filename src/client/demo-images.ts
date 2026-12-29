/**
 * Local demo previews: abstract SVG illustrations rendered to PNG in the
 * browser. They never call the host or an upstream provider and are not
 * written to history or the gallery.
 */
import type { GeneratedImage } from '../protocol.ts'

export const DEMO_IMAGE_LIMIT = 4
const DEMO_MAX_SIDE = 1024
const DEMO_PALETTES: ReadonlyArray<readonly [string, string, string, string]> = [
  ['#1b2a4a', '#2d4f8a', '#f6b26b', '#e8f1ff'],
  ['#2d1e4a', '#6b3fa0', '#f28cb1', '#f7ecff'],
  ['#0f3b3a', '#1f7a73', '#f4d06f', '#e6fff9'],
  ['#40251f', '#a35a38', '#ffd9a0', '#fff4e6'],
]

function clamp(value: number, lower: number, upper: number): number {
  return Math.min(upper, Math.max(lower, Math.trunc(Number.isFinite(value) ? value : lower)))
}

/** Keep the requested aspect ratio but bound local demo rendering to 1024px. */
export function demoDimensions(size: string): { width: number; height: number } {
  const match = /^(\d+)x(\d+)$/.exec(size.trim())
  if (match === null) return { width: 1024, height: 1024 }
  const width = Number(match[1])
  const height = Number(match[2])
  if (width <= 0 || height <= 0) return { width: 1024, height: 1024 }
  const scale = Math.min(1, DEMO_MAX_SIDE / Math.max(width, height))
  return {
    width: Math.max(64, Math.round(width * scale)),
    height: Math.max(64, Math.round(height * scale)),
  }
}

export function escapeDemoXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

/** Wrap a prompt for the SVG card, one line per entry, at most four lines. */
export function wrapDemoPrompt(prompt: string, maxChars = 20, maxLines = 4): string[] {
  const lines: string[] = []
  for (const paragraph of prompt.split(/\r?\n/)) {
    const clean = paragraph.trim()
    if (clean === '') continue
    for (let start = 0; start < clean.length; start += maxChars) {
      lines.push(clean.slice(start, start + maxChars))
      if (lines.length >= maxLines) return lines
    }
  }
  return lines.length === 0 ? [''] : lines
}

export interface DemoImageInput {
  prompt: string
  width: number
  height: number
  index: number
  total: number
  label: string
}

/** One deterministic abstract card, returned as an SVG string for testing/preview. */
export function demoImageSvg(input: DemoImageInput): string {
  const width = Math.max(64, Math.round(input.width))
  const height = Math.max(64, Math.round(input.height))
  const palette = DEMO_PALETTES[Math.max(0, input.index) % DEMO_PALETTES.length]!
  const safePrompt = escapeDemoXml(input.prompt.trim())
  const label = escapeDemoXml(input.label)
  const lines = wrapDemoPrompt(safePrompt)
  const fontSize = Math.max(15, Math.round(Math.min(width, height) * 0.046))
  const lineHeight = Math.round(fontSize * 1.38)
  const textTop = height * 0.56
  const rotate = ((input.index * 17) % 35) - 17
  const view = `${width} ${height}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${view}">
  <defs>
    <linearGradient id="demo-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${palette[0]}"/>
      <stop offset="0.55" stop-color="${palette[1]}"/>
      <stop offset="1" stop-color="${palette[2]}"/>
    </linearGradient>
    <radialGradient id="demo-glow" cx="0.78" cy="0.18" r="0.75">
      <stop offset="0" stop-color="${palette[3]}" stop-opacity="0.75"/>
      <stop offset="1" stop-color="${palette[3]}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#demo-bg)"/>
  <rect width="${width}" height="${height}" fill="url(#demo-glow)"/>
  <g opacity="0.22" stroke="${palette[3]}" stroke-width="${Math.max(1, Math.round(width / 512))}">
    ${Array.from({ length: 7 }, (_, line) => `<path d="M0 ${Math.round(height * (0.12 + line * 0.13))} L${width} ${Math.round(height * (0.06 + line * 0.13))}"/>`).join('')}
  </g>
  <circle cx="${Math.round(width * 0.24)}" cy="${Math.round(height * 0.26)}" r="${Math.round(Math.min(width, height) * 0.22)}" fill="${palette[3]}" opacity="0.18"/>
  <rect x="${Math.round(width * 0.58)}" y="${Math.round(height * 0.16)}" width="${Math.round(width * 0.28)}" height="${Math.round(height * 0.34)}" rx="${Math.round(width * 0.04)}" fill="${palette[3]}" opacity="0.14" transform="rotate(${rotate} ${Math.round(width * 0.72)} ${Math.round(height * 0.33)})"/>
  <rect x="0" y="${Math.round(height * 0.46)}" width="${width}" height="${Math.round(height * 0.54)}" fill="#0b1020" opacity="0.38"/>
  <text x="${Math.round(width * 0.06)}" y="${Math.round(height * 0.10)}" fill="${palette[3]}" font-family="system-ui, -apple-system, 'Noto Sans CJK SC', sans-serif" font-size="${Math.max(10, Math.round(fontSize * 0.62))}" font-weight="700" letter-spacing="${Math.max(1, Math.round(width / 400))}">${label}</text>
  <text x="${Math.round(width * 0.06)}" y="${Math.round(height * 0.16)}" fill="${palette[3]}" opacity="0.75" font-family="system-ui, sans-serif" font-size="${Math.max(10, Math.round(fontSize * 0.55))}">${input.index + 1} / ${input.total}</text>
  <text x="${Math.round(width * 0.06)}" y="${Math.round(textTop)}" fill="${palette[3]}" font-family="system-ui, -apple-system, 'Noto Sans CJK SC', sans-serif" font-size="${fontSize}" font-weight="600">
    ${lines.map((line, lineIndex) => `<tspan x="${Math.round(width * 0.06)}" dy="${lineIndex === 0 ? 0 : lineHeight}">${line}</tspan>`).join('')}
  </text>
  <text x="${Math.round(width * 0.06)}" y="${Math.round(height * 0.94)}" fill="${palette[3]}" opacity="0.55" font-family="system-ui, sans-serif" font-size="${Math.max(9, Math.round(fontSize * 0.5))}">${width}×${height}</text>
</svg>`
}

function loadSvg(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => { resolve(image) }
    image.onerror = () => { reject(new Error('demo image decode failed')) }
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

/** Render local demo cards to PNG data for the preview dialog. */
export async function renderDemoImages(input: {
  prompt: string
  count: number
  width: number
  height: number
  label: string
}): Promise<GeneratedImage[]> {
  const total = clamp(input.count, 1, DEMO_IMAGE_LIMIT)
  const width = clamp(input.width, 64, DEMO_MAX_SIDE)
  const height = clamp(input.height, 64, DEMO_MAX_SIDE)
  const result: GeneratedImage[] = []
  for (let index = 0; index < total; index += 1) {
    const svg = demoImageSvg({ prompt: input.prompt, width, height, index, total, label: input.label })
    const image = await loadSvg(svg)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('canvas unavailable')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const dataUrl = canvas.toDataURL('image/png')
    result.push({
      b64: dataUrl.slice(dataUrl.indexOf(',') + 1),
      mime: 'image/png',
      width,
      height,
      model: 'demo-local',
      revisedPrompt: input.prompt,
    })
  }
  return result
}
