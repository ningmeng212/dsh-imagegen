import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_PORTFOLIO_IMAGES,
  PORTFOLIO_THEMES,
  buildPortfolioHtml,
  buildPortfolioManifest,
  escapeHtml,
  normalizePortfolioOptions,
  portfolioDownloadName,
  portfolioImageName,
} from '../src/client/portfolio.ts'

function entry(overrides = {}) {
  return {
    id: 'a/b cdef',
    createdAt: Date.UTC(2026, 0, 2, 3, 4, 5),
    mode: 'text',
    model: 'model <x>',
    prompt: 'Prompt <script>alert(1)</script>',
    size: 'auto',
    quality: 'auto',
    detail: 'auto',
    n: 1,
    images: [{ url: '/api/image/a.png', mime: 'image/png' }],
    tags: ['tag'],
    ...overrides,
  }
}

function item(overrides = {}) {
  const image = entry(overrides.entry)
  return { entry: image, imageIndex: 0, src: 'images/001-abcdef-1.png', ...overrides }
}

test('normalizePortfolioOptions trims and defaults invalid values', () => {
  assert.deepEqual(normalizePortfolioOptions({}), {
    title: '我的作品集',
    subtitle: '',
    theme: 'gallery',
    showPrompt: true,
    showModel: true,
  })
  assert.deepEqual(normalizePortfolioOptions({ title: '  My Show  ', subtitle: '  line  ', theme: 'dark', showPrompt: false, showModel: false }), {
    title: 'My Show',
    subtitle: 'line',
    theme: 'dark',
    showPrompt: false,
    showModel: false,
  })
  assert.equal(normalizePortfolioOptions({ theme: 'nope' }).theme, 'gallery')
})

test('escapeHtml covers markup and quotes', () => {
  assert.equal(escapeHtml(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;')
})

test('portfolioImageName sanitizes ids and keeps sequence numbers', () => {
  assert.equal(portfolioImageName(1, entry(), 0, 'image/png'), 'images/001-abcdef-1.png')
  assert.equal(portfolioImageName(12, entry({ id: '../<>' }), 2, 'image/jpeg'), 'images/012-image-3.jpg')
  assert.equal(portfolioImageName(0, entry({ id: '../../' }), 0, 'image/webp'), 'images/001-image-1.webp')
  assert.equal(portfolioDownloadName(new Date('2026-12-29T12:00:00Z')), 'dsh-imagegen-portfolio-2026-12-29.zip')
})

test('buildPortfolioHtml renders safe static markup with optional metadata', () => {
  const html = buildPortfolioHtml(
    { title: 'Show <2026>', subtitle: 'A "demo"', theme: 'dark', showPrompt: true, showModel: true },
    [item()],
  )
  assert.match(html, /<title>Show &lt;2026&gt;<\/title>/)
  assert.match(html, /data-theme="dark"/)
  assert.match(html, /Prompt &lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /model &lt;x&gt;/)
  assert.match(html, /images\/001-abcdef-1\.png/)
  assert.match(html, /1 件作品/)
  assert.ok(!html.includes('<script>alert(1)</script>'))

  const hidden = buildPortfolioHtml(
    { title: 'Show', subtitle: '', theme: 'editorial', showPrompt: false, showModel: false },
    [item()],
  )
  assert.match(hidden, /data-theme="editorial"/)
  assert.ok(!hidden.includes('Prompt &lt;script&gt;'))
  assert.ok(!hidden.includes('model &lt;x&gt;'))
  assert.match(hidden, /文生图/)
})

test('buildPortfolioManifest follows visibility toggles', () => {
  const manifest = JSON.parse(buildPortfolioManifest(
    { title: 'Show', subtitle: '', theme: 'gallery', showPrompt: false, showModel: true },
    [item()],
    new Date('2026-12-29T00:00:00Z'),
  ))
  assert.equal(manifest.title, 'Show')
  assert.equal(manifest.generatedAt, '2026-12-29T00:00:00.000Z')
  assert.equal(manifest.items.length, 1)
  assert.equal(manifest.items[0].model, 'model <x>')
  assert.equal(manifest.items[0].prompt, undefined)
  assert.equal(manifest.items[0].image, 'images/001-abcdef-1.png')
})

test('portfolio constants stay bounded and themed', () => {
  assert.equal(MAX_PORTFOLIO_IMAGES, 200)
  assert.deepEqual(PORTFOLIO_THEMES.map(theme => theme.id), ['gallery', 'editorial', 'dark'])
})
