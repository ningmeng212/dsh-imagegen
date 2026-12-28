import test from 'node:test'
import assert from 'node:assert/strict'
import { hasRemovableBackground } from '../src/client/background-removal.ts'

test('accepts images with a removable background', () => {
  assert.equal(hasRemovableBackground(0.01), true)
  assert.equal(hasRemovableBackground(0.5), true)
  assert.equal(hasRemovableBackground(0.97), true)
})

test('rejects untouched images, the flat-image guard and invalid numbers', () => {
  assert.equal(hasRemovableBackground(0), false)
  assert.equal(hasRemovableBackground(0.98), false)
  assert.equal(hasRemovableBackground(-0.1), false)
  assert.equal(hasRemovableBackground(Number.NaN), false)
  assert.equal(hasRemovableBackground(Number.POSITIVE_INFINITY), false)
})
