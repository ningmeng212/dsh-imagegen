import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  CHARACTER_SHEET_MAX_SCENES, CHARACTER_SHEET_TEXT_LIMIT, CHARACTER_SHEET_VIEWS,
  buildCharacterBible, buildCharacterSheetPlan, buildCharacterViewPrompt, characterSheetExportJson,
  characterSheetFileBase, characterSheetMarkdown, emptyCharacterProfile, isCharacterProfileReady,
  normalizeCharacterProfile,
} from '../src/client/character-sheet.ts'
import { en, ru, zh } from '../src/client/locales.ts'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

const profile = {
  name: '林夏',
  gender: '女',
  age: '22',
  appearance: '黑色短发，绿色眼睛，小痣',
  outfit: '深蓝风衣',
  personality: '冷静',
  world: '雨夜都市',
  extras: '随身旧怀表',
  style: 'anime',
}

test('character profile normalizes and requires name plus appearance', () => {
  const empty = emptyCharacterProfile()
  assert.equal(isCharacterProfileReady(empty), false)
  assert.equal(isCharacterProfileReady(normalizeCharacterProfile(profile)), true)
  assert.equal(isCharacterProfileReady(normalizeCharacterProfile({ name: 'A', appearance: '  ' })), false)
  const long = normalizeCharacterProfile({ ...profile, appearance: 'x'.repeat(CHARACTER_SHEET_TEXT_LIMIT + 50), style: 'bad' })
  assert.equal(long.appearance.length, CHARACTER_SHEET_TEXT_LIMIT)
  assert.equal(long.style, 'cinematic')
})

test('character bible and view prompts carry identity and consistency', () => {
  const bible = buildCharacterBible(profile)
  assert.match(bible, /Name: 林夏/)
  assert.match(bible, /Appearance: 黑色短发/)
  assert.match(bible, /Outfit: 深蓝风衣/)
  assert.match(bible, /Art style: clean anime illustration/)

  assert.equal(buildCharacterViewPrompt({}, 'portrait'), '')
  const portrait = buildCharacterViewPrompt(profile, 'portrait')
  assert.match(portrait, /Character portrait, upper body/)
  assert.match(portrait, /林夏/)
  assert.match(portrait, /深蓝风衣/)
  assert.match(portrait, /consistent across images/)
  assert.match(portrait, /clean anime illustration/)
  assert.match(portrait, /No text, no watermark/)

  const fullBody = buildCharacterViewPrompt(profile, 'fullBody')
  assert.match(fullBody, /turnaround/)
  assert.match(fullBody, /T-pose/)
  const expressions = buildCharacterViewPrompt(profile, 'expressions')
  assert.match(expressions, /expression sheet/)
  assert.match(expressions, /neutral, happy, angry, sad, surprised/)
  const scene = buildCharacterViewPrompt(profile, 'scene')
  assert.match(scene, /雨夜都市/)
  assert.match(scene, /character identity/)

  const plan = buildCharacterSheetPlan(profile)
  assert.deepEqual(Object.keys(plan.views).sort(), [...CHARACTER_SHEET_VIEWS].sort())
  assert.equal(plan.scenes.length, 1)
  assert.ok(CHARACTER_SHEET_VIEWS.length === 4)
  assert.ok(CHARACTER_SHEET_MAX_SCENES >= 1)
})

test('character sheet exports markdown, JSON and safe file base', () => {
  const markdown = characterSheetMarkdown(profile)
  assert.match(markdown, /^# 林夏 — Character Sheet/)
  assert.match(markdown, /## Bible/)
  assert.match(markdown, /### portrait/)
  assert.match(markdown, /### expressions/)
  const json = JSON.parse(characterSheetExportJson(profile))
  assert.equal(json.profile.name, '林夏')
  assert.equal(json.plan.views.portrait, buildCharacterViewPrompt(profile, 'portrait'))
  assert.equal(characterSheetFileBase('林夏'), '林夏')
  assert.equal(characterSheetFileBase(' a/b:c '), 'a-b-c')
  assert.equal(characterSheetFileBase(''), 'character')
})

test('character sheet locales and UI wiring exist', () => {
  const keys = ['characterSheet.title', 'characterSheet.generate', 'characterSheet.view.portrait', 'characterSheet.view.fullBody', 'characterSheet.saveToGallery', 'characterSheet.needName']
  for (const key of keys) for (const locale of [zh, en, ru]) assert.equal(typeof locale[key], 'string', key)
  const panel = read('src/client/ImageGenPanel.tsx')
  assert.match(panel, /data-character-sheet-open/)
  assert.match(panel, /open-character-sheet/)
  assert.match(panel, /<CharacterSheetDialog/)
  assert.match(panel, /onSaveImage=\{async \(image\)/)
  const dialog = read('src/client/CharacterSheetDialog.tsx')
  assert.match(dialog, /character\.md/)
  assert.match(dialog, /character\.json/)
  assert.match(dialog, /createZipStore/)
})
