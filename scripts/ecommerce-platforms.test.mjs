import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ECOMMERCE_PLATFORM_PRESETS,
  applyEcommercePlatformPreset,
  ecommercePlatformGuidance,
  ecommercePlatformPreset,
} from '../src/client/ecommerce-platforms.ts'

const draft = {
  projectId: '', projectName: '', category: '通用商品', platform: '通用', language: '中文', size: '1:1',
  productName: '', promptInfo: '', slots: [],
}

test('platform presets cover the original choices and use generation ratios', () => {
  const ids = ECOMMERCE_PLATFORM_PRESETS.map(preset => preset.id)
  assert.ok(ids.includes('通用'))
  assert.ok(ids.includes('淘宝 / 京东'))
  assert.ok(ids.includes('Amazon'))
  assert.equal(new Set(ids).size, ids.length)
  for (const preset of ECOMMERCE_PLATFORM_PRESETS) {
    assert.match(preset.size, /^(1:1|3:4|4:3|9:16|2:3|3:2|16:9|21:9)$/)
    assert.ok(preset.language.length > 0)
  }
})

test('selecting a platform applies its recommended size and language', () => {
  const amazon = applyEcommercePlatformPreset(draft, 'Amazon')
  assert.equal(amazon.platform, 'Amazon')
  assert.equal(amazon.size, '1:1')
  assert.equal(amazon.language, 'English')
  const red = applyEcommercePlatformPreset(draft, '小红书')
  assert.equal(red.platform, '小红书')
  assert.equal(red.size, '3:4')
  assert.equal(red.language, '中文')
})

test('unknown platforms are preserved without changing other fields', () => {
  const custom = applyEcommercePlatformPreset({ ...draft, size: '4:3', language: 'Deutsch' }, '自定义平台')
  assert.equal(custom.platform, '自定义平台')
  assert.equal(custom.size, '4:3')
  assert.equal(custom.language, 'Deutsch')
  assert.equal(ecommercePlatformPreset('自定义平台'), undefined)
  assert.equal(ecommercePlatformGuidance('自定义平台'), '')
})

test('Amazon and Chinese platforms carry distinct guidance', () => {
  assert.match(ecommercePlatformGuidance('Amazon'), /white background/i)
  assert.match(ecommercePlatformGuidance('淘宝 / 京东'), /背景干净/)
  assert.equal(ecommercePlatformGuidance('通用'), '')
})
