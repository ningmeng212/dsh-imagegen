import test from 'node:test'
import assert from 'node:assert/strict'
import { clampComparePosition, galleryComparePair, resolveCompareEntries } from '../src/client/gallery-compare.ts'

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
