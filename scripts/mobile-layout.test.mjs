import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const panelCss = await fs.readFile(path.join(root, 'src/client/panel.module.css'), 'utf8')
const navCss = await fs.readFile(path.join(root, 'src/client/GooeyNav.module.css'), 'utf8')
const resultCss = await fs.readFile(path.join(root, 'src/client/studio-results.module.css'), 'utf8')

function section(css, start, end) {
  const from = css.indexOf(start)
  assert.notEqual(from, -1, `missing CSS section: ${start}`)
  const to = end === undefined ? css.length : css.indexOf(end, from + start.length)
  assert.notEqual(to, -1, `missing CSS end marker: ${end}`)
  return css.slice(from, to)
}

test('collapsed chat leaves the center column a single full-height row', () => {
  const collapse = section(
    panelCss,
    'html[data-dsh-imagegen-chat-collapsed][data-dsh-imagegen-active]:not([data-dsh-taskboard-active]):not([data-dsh-ssh-active]) [data-pane=\'conversation\'],',
    '/* Drop the Conversation while the chat toggle is collapsed.',
  )
  assert.match(collapse, /grid-template-rows:\s*minmax\(0,\s*1fr\)/)
})

test('phone and short landscape layouts split the center column without reserving a chat row', () => {
  const mobile = section(panelCss, '@media (max-width: 900px) {', '/* --- frame chrome on 0.2.x')
  assert.match(mobile, /grid-template-columns:\s*minmax\(0,\s*1fr\)/)
  assert.match(mobile, /grid-template-rows:\s*minmax\(0,\s*1fr\)\s+minmax\(160px,\s*38%\)/)
  assert.match(mobile, /overflow-y:\s*hidden/)
  assert.doesNotMatch(mobile, /minmax\(340px/)
})

test('short landscape and narrow screens stack config and results and let the studio scroll', () => {
  const stacked = section(
    panelCss,
    '@media (max-width: 900px), (orientation: landscape) and (max-height: 600px) {',
    '.comparisonPpt {',
  )
  assert.match(stacked, /\.studio\s*\{[^}]*overflow-y:\s*auto/)
  assert.match(stacked, /\.generation\s*\{[^}]*flex-direction:\s*column/)
  assert.match(stacked, /\.config\s*\{[^}]*height:\s*auto/)
  assert.match(stacked, /\.configScroll\s*\{[^}]*overflow:\s*visible/)
  assert.match(stacked, /\.canvas\s*\{[^}]*height:\s*clamp\(260px,\s*72dvh,\s*640px\)/)
  assert.doesNotMatch(stacked, /\.studio\s*\{[^}]*grid-template/)
})

test('the workspace tab bar scrolls horizontally on the wider phone-landscape breakpoint', () => {
  assert.match(navCss, /@media \(max-width: 900px\)\s*\{[^}]*overflow-x:\s*auto/)
  assert.doesNotMatch(navCss, /@media \(max-width: 760px\)\s*\{[^}]*overflow-x:\s*auto/)
})

test('phone result boards stay two columns instead of stacking landscape pairs', () => {
  assert.match(resultCss, /\.grid\[data-compact\]\s*>\s*\.row\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
  assert.match(resultCss, /\.grid\[data-compact\]\[data-scroll\]\s*>\s*\.row\s*\{[^}]*min-height:\s*0/)
  assert.match(resultCss, /\.grid\[data-landscape-pair\]:not\(\[data-compact\]\)\s*>\s*\.row/)
})

test('mobile gallery toolbar actions stay compact below the folder title', () => {
  const stacked = section(
    panelCss,
    '@media (max-width: 900px), (orientation: landscape) and (max-height: 600px) {',
    '.comparisonPpt {',
  )
  assert.match(stacked, /\.galleryToolbar\s*\{[^}]*justify-content:\s*flex-start/)
  assert.match(stacked, /\.galleryToolbarActions\s*\{[^}]*flex:\s*none/)
})

test('hosts without a shell sidebar get an in-panel history drawer', async () => {
  const panel = await fs.readFile(path.join(root, 'src/client/ImageGenPanel.tsx'), 'utf8')
  assert.match(panel, /data-history-drawer-open=""/)
  assert.match(panel, /historyDrawerAvailable = sidebarHistoryHost === null \|\| narrowSidebarViewport/)
  assert.match(panel, /sidebarHistoryHost !== null && !historyDrawerOpen && historyPanel !== null/)
  assert.match(panel, /\{historyDrawerOpen \? \(/)
  assert.match(panel, /data-history-drawer=""/)
  assert.match(panel, /data-history-drawer-close=""/)
  assert.match(panel, /mobileSidebarBackdrop/)
  assert.doesNotMatch(panel, /data-trash-open=""/)
  assert.match(panel, /data-history-trash=""/)
  assert.match(panelCss, /\.mobileSidebarBackdrop\s*\{[^}]*position:\s*fixed/)
  assert.match(panelCss, /\.mobileSidebarDrawer\s*>\s*\.history\s*\{[^}]*flex:\s*1/)
})
