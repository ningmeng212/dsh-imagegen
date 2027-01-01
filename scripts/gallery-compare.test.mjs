import test from 'node:test'
import assert from 'node:assert/strict'
import { clampComparePosition, compareCompositeLayout, COMPARE_COMPOSITE_MAX_HEIGHT, galleryComparePair, resolveCompareEntries } from '../src/client/gallery-compare.ts'

test('galleryComparePair picks the first two distinct ids', () => {
  assert.deepEqual(galleryComparePair(['a', 'a', '', 'b', 'c']), ['a', 'b'])
  assert.deepEqual(galleryComparePair(new Set(['x', 'y'])), ['x', 'y'])
  assert.equal(galleryComparePair(['a']), undefined)
  assert.equal(galleryComparePair([]), undefined)
})

test('clampComparePosition keeps the slider in 0..100', () => {
  assert.equal(clampComparePosition(-5), 0)
  assert.equal(clampComparePosition(150), 100)
  assert.equal(clampComparePosition(42.6), 43)
  assert.equal(clampComparePosition(Number.NaN), 50)
})

test('resolveCompareEntries preserves pair order and hides missing entries', () => {
  const entries = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const pair = resolveCompareEntries(entries, ['c', 'a'])
  assert.deepEqual(pair?.map(entry => entry.id), ['c', 'a'])
  assert.equal(resolveCompareEntries(entries, ['a', 'missing']), undefined)
  assert.equal(resolveCompareEntries(entries, null), undefined)
})

test('compareCompositeLayout aligns two images side by side', () => {
  const layout = compareCompositeLayout({ width: 100, height: 50 }, { width: 30, height: 60 })
  assert.equal(layout.first.height, 60)
  assert.equal(layout.second.height, 60)
  assert.equal(layout.first.width, 120)
  assert.equal(layout.second.width, 30)
  assert.equal(layout.first.y, layout.second.y)
  assert.equal(layout.second.x, layout.first.x + layout.first.width + layout.gap)
  assert.equal(layout.width, layout.padding * 2 + layout.first.width + layout.gap + layout.second.width)
  assert.equal(layout.height, layout.padding * 2 + layout.headerHeight + layout.first.height)
})

test('compareCompositeLayout caps tall images and tolerates bad dimensions', () => {
  const tall = compareCompositeLayout({ width: 2000, height: 4000 }, { width: 1000, height: 4000 })
  assert.equal(tall.first.height, COMPARE_COMPOSITE_MAX_HEIGHT)
  assert.equal(tall.first.width, 800)
  assert.equal(tall.second.width, 400)
  const broken = compareCompositeLayout({ width: 0, height: Number.NaN }, { width: -3, height: 0 })
  assert.equal(broken.first.height, 1)
  assert.equal(broken.first.width, 1)
  assert.equal(Number.isFinite(broken.width), true)
  assert.equal(Number.isFinite(broken.height), true)
})
