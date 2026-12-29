import type { HistoryEntry } from '../protocol.ts'
import { exportExtensionFor } from './image-postprocess.ts'

export const MAX_PORTFOLIO_IMAGES = 200
export const PORTFOLIO_THEMES = [
  { id: 'gallery', label: '画廊' },
  { id: 'editorial', label: '杂志' },
  { id: 'dark', label: '暗色' },
] as const

export type PortfolioTheme = typeof PORTFOLIO_THEMES[number]['id']

export interface PortfolioOptions {
  title: string
  subtitle: string
  theme: PortfolioTheme
  showPrompt: boolean
  showModel: boolean
}

export interface PortfolioItem {
  entry: HistoryEntry
  imageIndex: number
  src: string
}

export function isPortfolioTheme(value: string): value is PortfolioTheme {
  return PORTFOLIO_THEMES.some(theme => theme.id === value)
}

export function normalizePortfolioOptions(value: Partial<PortfolioOptions>): PortfolioOptions {
  const title = (value.title ?? '').trim().slice(0, 80)
  const subtitle = (value.subtitle ?? '').trim().slice(0, 240)
  const theme = value.theme !== undefined && isPortfolioTheme(value.theme) ? value.theme : 'gallery'
  return {
    title: title === '' ? '我的作品集' : title,
    subtitle,
    theme,
    showPrompt: value.showPrompt !== false,
    showModel: value.showModel !== false,
  }
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function portfolioImageName(ordinal: number, entry: HistoryEntry, imageIndex: number, mime: string): string {
  const id = entry.id.replace(/[^a-zA-Z0-9_-]+/g, '').slice(0, 8) || 'image'
  const number = String(Math.max(1, Math.trunc(ordinal))).padStart(3, '0')
  return `images/${number}-${id}-${Math.max(0, Math.trunc(imageIndex)) + 1}.${exportExtensionFor(mime)}`
}

export function portfolioDownloadName(now = new Date()): string {
  return `dsh-imagegen-portfolio-${now.toISOString().slice(0, 10)}.zip`
}

function dateLabel(createdAt: number): string {
  const date = new Date(createdAt)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10)
}

export function buildPortfolioManifest(options: PortfolioOptions, items: PortfolioItem[], now = new Date()): string {
  const normalized = normalizePortfolioOptions(options)
  return JSON.stringify({
    version: 1,
    generatedAt: now.toISOString(),
    title: normalized.title,
    subtitle: normalized.subtitle,
    theme: normalized.theme,
    items: items.map((item, index) => {
      const image = item.entry.images[item.imageIndex]
      return {
        index: index + 1,
        image: item.src,
        entryId: item.entry.id,
        createdAt: item.entry.createdAt,
        mode: item.entry.mode,
        ...normalized.showModel ? { model: item.entry.model } : {},
        ...normalized.showPrompt ? { prompt: item.entry.prompt } : {},
        ...item.entry.tags !== undefined ? { tags: item.entry.tags } : {},
        ...image?.revisedPrompt !== undefined && normalized.showPrompt ? { revisedPrompt: image.revisedPrompt } : {},
      }
    }),
  }, null, 2)
}

export function buildPortfolioHtml(options: PortfolioOptions, items: PortfolioItem[]): string {
  const normalized = normalizePortfolioOptions(options)
  const cards = items.map((item, index) => {
    const entry = item.entry
    const image = entry.images[item.imageIndex]
    const alt = (normalized.showPrompt ? entry.prompt.trim() : '').slice(0, 120) || `${normalized.title} #${index + 1}`
    const date = dateLabel(entry.createdAt)
    const model = normalized.showModel && entry.model.trim() !== ''
      ? `<p class="model">${escapeHtml(entry.model)}</p>`
      : ''
    const prompt = normalized.showPrompt && entry.prompt.trim() !== ''
      ? `<p class="prompt">${escapeHtml(entry.prompt)}</p>`
      : ''
    const revised = normalized.showPrompt && image?.revisedPrompt !== undefined && image.revisedPrompt.trim() !== ''
      ? `<p class="prompt revised">${escapeHtml(image.revisedPrompt)}</p>`
      : ''
    const metadata = [date, entry.mode === 'edit' ? '图生图' : '文生图'].filter(Boolean).map(value => `<span>${escapeHtml(value)}</span>`).join('')
    return `<figure class="card">
  <button class="frame" type="button" data-src="${escapeHtml(item.src)}" aria-label="查看作品 ${index + 1}">
    <img src="${escapeHtml(item.src)}" loading="lazy" alt="${escapeHtml(alt)}">
  </button>
  <figcaption>
    <div class="meta"><span class="index">#${String(index + 1).padStart(2, '0')}</span>${metadata}</div>
    ${model}
    ${prompt}
    ${revised}
  </figcaption>
</figure>`
  }).join('\n')

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(normalized.title)}</title>
  <style>
    :root { color-scheme: light; --bg: #f6f5f1; --surface: #fff; --ink: #1d1d22; --muted: #6b6c78; --line: #e2e1dc; --accent: #3859bf; }
    [data-theme="dark"] { color-scheme: dark; --bg: #111317; --surface: #1b1e24; --ink: #ecedf2; --muted: #a0a3b0; --line: #2c3038; --accent: #8aa4ff; }
    [data-theme="editorial"] { color-scheme: light; --bg: #f4efe7; --surface: #fbf8f2; --ink: #2b2118; --muted: #776657; --line: #d9cdbf; --accent: #9a4e2b; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
    .page { width: min(1180px, calc(100% - 32px)); margin: 0 auto; padding: 44px 0 64px; }
    header { margin-bottom: 28px; }
    h1 { margin: 0; font-size: clamp(26px, 4vw, 46px); line-height: 1.15; letter-spacing: -.02em; }
    .subtitle { margin: 10px 0 0; color: var(--muted); font-size: 16px; max-width: 70ch; overflow-wrap: anywhere; }
    .count { margin: 14px 0 0; color: var(--muted); font-size: 12px; letter-spacing: .04em; text-transform: uppercase; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 20px; align-items: start; }
    [data-theme="editorial"] .grid { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 28px; }
    .card { margin: 0; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
    [data-theme="editorial"] .card { border-radius: 0; background: transparent; border-width: 0 0 1px; }
    .frame { display: block; width: 100%; padding: 0; border: 0; background: var(--bg); cursor: zoom-in; line-height: 0; }
    .frame img { display: block; width: 100%; height: auto; max-height: 520px; object-fit: cover; }
    figcaption { padding: 14px 16px 16px; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; color: var(--muted); font-size: 11px; letter-spacing: .03em; }
    .index { color: var(--accent); font-weight: 700; }
    .model { margin: 8px 0 0; font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }
    .prompt { margin: 8px 0 0; color: var(--muted); font-size: 12px; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .revised { padding-top: 6px; border-top: 1px dashed var(--line); }
    .empty { padding: 40px; border: 1px dashed var(--line); border-radius: 12px; color: var(--muted); text-align: center; }
    .lightbox { position: fixed; inset: 0; z-index: 10; display: grid; place-items: center; padding: 24px; background: rgb(0 0 0 / 86%); }
    .lightbox[hidden] { display: none; }
    .lightbox img { max-width: 100%; max-height: 86vh; object-fit: contain; box-shadow: 0 18px 60px rgb(0 0 0 / 35%); }
    .close { position: absolute; top: 14px; right: 18px; width: 40px; height: 40px; border: 1px solid rgb(255 255 255 / 35%); border-radius: 999px; background: rgb(0 0 0 / 35%); color: #fff; font-size: 24px; line-height: 1; cursor: pointer; }
    footer { margin-top: 34px; color: var(--muted); font-size: 12px; }
    @media (max-width: 560px) { .page { width: min(100% - 20px, 1180px); padding-top: 26px; } .grid { gap: 14px; } }
  </style>
</head>
<body>
  <div class="page" data-theme="${normalized.theme}">
    <header>
      <h1>${escapeHtml(normalized.title)}</h1>
      ${normalized.subtitle === '' ? '' : `<p class="subtitle">${escapeHtml(normalized.subtitle)}</p>`}
      <p class="count">${items.length} 件作品 · 静态作品集</p>
    </header>
    ${items.length === 0 ? '<p class="empty">还没有选中的作品。</p>' : `<main class="grid">\n${cards}\n</main>`}
    <footer>由 dsh-imagegen 导出。图片与页面文件位于同一目录，整包解压后直接打开 index.html 即可浏览。</footer>
  </div>
  <div class="lightbox" id="lightbox" hidden>
    <button class="close" type="button" aria-label="关闭">×</button>
    <img id="lightbox-image" alt="">
  </div>
  <script>
    (function () {
      var overlay = document.getElementById('lightbox');
      var image = document.getElementById('lightbox-image');
      if (!overlay || !image) return;
      document.querySelectorAll('.frame').forEach(function (button) {
        button.addEventListener('click', function () {
          image.src = button.getAttribute('data-src') || '';
          overlay.hidden = false;
        });
      });
      overlay.addEventListener('click', function (event) {
        if (event.target === overlay || event.target.classList.contains('close')) overlay.hidden = true;
      });
      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') overlay.hidden = true;
      });
    })();
  </script>
</body>
</html>
`
}
