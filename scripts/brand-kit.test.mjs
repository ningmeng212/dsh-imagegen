import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BRAND_KIT_LIMITS,
  BRAND_KIT_STORAGE_KEY,
  appendBrandPrompt,
  brandKitPrompt,
  brandKitSummary,
  brandKitsFromJson,
  brandKitsToJson,
  loadBrandKits,
  mergeBrandKits,
  newBrandKitId,
  normalizeBrandKit,
  saveBrandKits,
} from '../src/client/brand-kit.ts'

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    dump: () => Object.fromEntries(values),
  }
}

const baseKit = {
  name: ' 山野咖啡 ',
  style: '自然光、胶片质感',
  tone: '克制、温暖',
  colors: ['#abc', '#2F4F3A', '#abc', 'not-a-color'],
  fonts: ['思源黑体', 'Georgia', '思源黑体'],
  watermark: '© 山野咖啡',
}

test('normalize collects bounded fields, expands short hex colors and rejects empty names', () => {
  const kit = normalizeBrandKit(baseKit, 1000)
  assert.ok(kit)
  assert.equal(kit.name, '山野咖啡')
  assert.deepEqual(kit.colors, ['#AABBCC', '#2F4F3A'])
  assert.deepEqual(kit.fonts, ['思源黑体', 'Georgia'])
  assert.equal(kit.updatedAt, 1000)
  assert.match(kit.id, /^brand-/)
  assert.equal(normalizeBrandKit({ name: '   ' }), undefined)
  assert.equal(normalizeBrandKit(null), undefined)
})

test('normalize caps colors, fonts and long copy', () => {
  const colors = Array.from({ length: 12 }, (_, i) => `#${(i + 16).toString(16).repeat(3)}`)
  const fonts = Array.from({ length: 10 }, (_, i) => `Font ${i}`)
  const kit = normalizeBrandKit({ name: 'x'.repeat(80), style: 's'.repeat(400), tone: 't'.repeat(200), colors, fonts, watermark: 'w'.repeat(200) })
  assert.ok(kit)
  assert.equal(kit.name.length, BRAND_KIT_LIMITS.name)
  assert.equal(kit.style.length, BRAND_KIT_LIMITS.style)
  assert.equal(kit.tone.length, BRAND_KIT_LIMITS.tone)
  assert.equal(kit.colors.length, BRAND_KIT_LIMITS.colors)
  assert.equal(kit.fonts.length, BRAND_KIT_LIMITS.fonts)
  assert.equal(kit.watermark.length, BRAND_KIT_LIMITS.watermark)
})

test('load/save round-trips kits and corrupt storage degrades to empty', () => {
  const storage = memoryStorage()
  const kit = normalizeBrandKit({ ...baseKit, id: 'brand-one', updatedAt: 20 }, 10)
  const saved = saveBrandKits(storage, [kit, kit, { name: '' }])
  assert.equal(saved.length, 1)
  const loaded = loadBrandKits(storage)
  assert.deepEqual(loaded, saved)
  assert.ok(JSON.parse(storage.dump()[BRAND_KIT_STORAGE_KEY]))
  assert.deepEqual(loadBrandKits(memoryStorage({ [BRAND_KIT_STORAGE_KEY]: 'not-json' })), [])
})

test('prompt block includes only populated fields and append is idempotent', () => {
  const kit = normalizeBrandKit({ ...baseKit, id: 'brand-one', updatedAt: 20 }, 10)
  assert.ok(kit)
  const prompt = brandKitPrompt(kit)
  assert.match(prompt, /Brand kit: 山野咖啡\./)
  assert.match(prompt, /Palette: #AABBCC, #2F4F3A\./)
  assert.doesNotMatch(brandKitPrompt({ ...kit, style: '', tone: '', colors: [], fonts: [] }), /Visual style|Tone|Palette|Typography/)
  const once = appendBrandPrompt('a cozy cafe corner', kit)
  assert.match(once, /a cozy cafe corner\n\nBrand kit: 山野咖啡\./)
  assert.equal(appendBrandPrompt(once, kit), once)
  assert.equal(appendBrandPrompt('', kit), prompt)
  assert.match(brandKitSummary(kit), /自然光、胶片质感 · 克制、温暖 · #AABBCC/)
})

test('export/import validates the envelope and skips invalid entries', () => {
  const kit = normalizeBrandKit({ ...baseKit, id: 'brand-one', updatedAt: 20 }, 10)
  const text = brandKitsToJson([kit])
  assert.deepEqual(brandKitsFromJson(text, 10), [kit])
  assert.deepEqual(brandKitsFromJson(JSON.stringify([kit, { name: '' }]), 10), [kit])
  assert.throws(() => brandKitsFromJson('{}'), /Invalid brand kit file/)
  assert.throws(() => brandKitsFromJson('not-json'))
})

test('merge replaces same ids, sorts by updated time and enforces the kit cap', () => {
  const existing = Array.from({ length: 10 }, (_, i) => normalizeBrandKit({ name: `A${i}`, id: `a-${i}`, updatedAt: i + 1 }, 1))
  const incoming = [
    normalizeBrandKit({ name: 'A0 updated', id: 'a-0', updatedAt: 99 }, 1),
    normalizeBrandKit({ name: 'B', id: 'b-0', updatedAt: 100 }, 1),
  ]
  const merged = mergeBrandKits(existing, incoming, 1)
  assert.equal(merged[0].id, 'b-0')
  assert.equal(merged[1].name, 'A0 updated')
  assert.equal(merged.length, 11)
  const capped = mergeBrandKits([], Array.from({ length: 30 }, (_, i) => ({ name: `K${i}`, id: `k-${i}`, updatedAt: i })), 1)
  assert.equal(capped.length, BRAND_KIT_LIMITS.kits)
  assert.notEqual(newBrandKitId(5), newBrandKitId(5))
})
