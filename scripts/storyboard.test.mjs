import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  MAX_STORYBOARD_SHOTS, STORYBOARD_CAMERAS, STORYBOARD_STYLES, STORYBOARD_TEXT_LIMIT,
  buildStoryboardPrompt, normalizeStoryboardCamera, normalizeStoryboardDuration, normalizeStoryboardStyle,
  parseStoryboard, rebuildStoryboardPrompts, refreshStoryboardPrompt, storyboardExportJson,
  storyboardFileBase, storyboardMarkdown,
} from '../src/client/storyboard.ts'
import { en, ru, zh } from '../src/client/locales.ts'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

test('parseStoryboard splits a markdown shot list and detects camera, duration and title', () => {
  const plan = parseStoryboard('# 雨夜追踪\n\n镜头 1：雨夜街道，主角撑伞走过，全景，4s\n镜头 2：主角回头，特写，6s', 'cinematic')
  assert.equal(plan.title, '雨夜追踪')
  assert.equal(plan.shots.length, 2)
  assert.equal(plan.truncated, false)
  assert.equal(plan.shots[0].camera, 'wide')
  assert.equal(plan.shots[0].duration, 4)
  assert.equal(plan.shots[1].camera, 'close')
  assert.equal(plan.shots[1].duration, 6)
  assert.match(plan.shots[0].prompt, /《雨夜追踪》/)
  assert.match(plan.shots[0].prompt, /第 1\/2 个分镜画面/)
  assert.match(plan.shots[0].prompt, /wide shot/)
  assert.match(plan.shots[0].prompt, /cinematic film still/)
  assert.match(plan.shots[0].prompt, /不要添加字幕/)
})

test('parseStoryboard accepts blank-line paragraphs, English markers and numbered lists', () => {
  const paragraphs = parseStoryboard('An aerial view of the city at dusk, 5s\n\nA low-angle shot of the hero, 2s')
  assert.equal(paragraphs.title, '未命名故事板')
  assert.equal(paragraphs.shots.length, 2)
  assert.equal(paragraphs.shots[0].camera, 'aerial')
  assert.equal(paragraphs.shots[0].duration, 5)
  assert.equal(paragraphs.shots[1].camera, 'low-angle')
  assert.equal(paragraphs.shots[1].duration, 2)

  const english = parseStoryboard('Shot 1: Wide shot of the station, 3s\nShot 2: Over-the-shoulder close-up, 2s')
  assert.equal(english.shots.length, 2)
  assert.equal(english.shots[1].camera, 'over-shoulder')

  const numbered = parseStoryboard('1. 开场全景，5s\n2. 主角中景，3s')
  assert.equal(numbered.shots.length, 2)
  assert.equal(numbered.shots[0].camera, 'wide')
  assert.equal(numbered.shots[1].camera, 'medium')

  const empty = parseStoryboard('   ')
  assert.deepEqual(empty.shots, [])
  assert.equal(empty.truncated, false)
})

test('parseStoryboard caps shots and text length', () => {
  const lines = Array.from({ length: MAX_STORYBOARD_SHOTS + 8 }, (_, index) => `镜头 ${index + 1}：画面 ${index + 1}`).join('\n')
  const plan = parseStoryboard(lines)
  assert.equal(plan.shots.length, MAX_STORYBOARD_SHOTS)
  assert.equal(plan.truncated, true)

  const long = parseStoryboard('镜头 1：' + '长'.repeat(STORYBOARD_TEXT_LIMIT + 100))
  assert.equal(long.truncated, true)
  assert.equal(long.shots.length, 1)
})

test('storyboard prompt, style rebuild and field normalizers behave', () => {
  assert.equal(normalizeStoryboardCamera('nope'), 'wide')
  assert.equal(normalizeStoryboardCamera('close'), 'close')
  assert.equal(normalizeStoryboardStyle('nope'), 'cinematic')
  assert.equal(normalizeStoryboardDuration(0), 1)
  assert.equal(normalizeStoryboardDuration(99), 30)
  assert.equal(normalizeStoryboardDuration('bad'), 3)
  assert.equal(normalizeStoryboardDuration('7'), 7)
  assert.deepEqual([...STORYBOARD_CAMERAS].length, 6)
  assert.deepEqual([...STORYBOARD_STYLES].length, 5)

  const prompt = buildStoryboardPrompt('标题', { title: '开场', description: '街道', camera: 'medium' }, 'anime', 0, 3)
  assert.match(prompt, /第 1\/3 个分镜画面（开场）/)
  assert.match(prompt, /anime cel shading/)
  const noDescription = buildStoryboardPrompt('标题', { title: '', description: '', camera: 'wide' }, 'ink', 1, 2)
  assert.match(noDescription, /镜头 2/)

  const shot = { title: '开场', description: '街道', camera: 'medium', duration: 4, prompt: 'old' }
  const refreshed = refreshStoryboardPrompt('标题', shot, 'watercolor', 0, 2)
  assert.match(refreshed.prompt, /watercolor illustration/)
  const rebuilt = rebuildStoryboardPrompts('标题', [shot], 'realistic')
  assert.match(rebuilt[0].prompt, /photorealistic/)
})

test('storyboard exports produce markdown, JSON and safe file names', () => {
  const shots = [{ title: 'A | B', description: 'x', camera: 'wide', duration: 4, prompt: '画面内容：街道。整体风格：cinematic' }]
  const markdown = storyboardMarkdown('标题', shots)
  assert.match(markdown, /^# 故事板：标题/)
  assert.match(markdown, /A \\\| B/)
  assert.match(markdown, /街道/)
  const json = JSON.parse(storyboardExportJson('标题', shots))
  assert.equal(json.title, '标题')
  assert.equal(json.shots[0].duration, 4)
  assert.equal(storyboardFileBase({ ...shots[0], title: 'a/b:c' }, 0), '01-a-b-c')
  assert.equal(storyboardFileBase({ ...shots[0], title: '' }, 9), '10-shot')
})

test('storyboard locales and UI wiring exist', () => {
  const keys = ['storyboard.title', 'storyboard.parse', 'storyboard.generate', 'storyboard.downloadAll', 'storyboard.style.anime', 'storyboard.camera.over-shoulder']
  for (const key of keys) for (const locale of [zh, en, ru]) assert.equal(typeof locale[key], 'string', key)
  const panel = read('src/client/ImageGenPanel.tsx')
  assert.match(panel, /data-storyboard-open/)
  assert.match(panel, /open-storyboard/)
  assert.match(panel, /<StoryboardDialog/)
  const dialog = read('src/client/StoryboardDialog.tsx')
  assert.match(dialog, /storyboard\.md/)
  assert.match(dialog, /storyboard\.json/)
  assert.match(dialog, /createZipStore/)
})
