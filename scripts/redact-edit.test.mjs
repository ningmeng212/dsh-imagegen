import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isRedactStyle, normalizeRedactRect, REDACT_STYLES, redactBlockSize, redactBlurRadius,
  redactPixelRect, REDACT_MIN_SIZE,
} from '../src/client/redact-edit.ts'
import { en, ru, zh } from '../src/client/locales.ts'

test('redact styles and every locale key are present', () => {
  assert.deepEqual(REDACT_STYLES.map(style => style.id), ['mosaic', 'blur', 'solid'])
  assert.equal(new Set(REDACT_STYLES.map(style => style.labelKey)).size, REDACT_STYLES.length)
  assert.equal(isRedactStyle('mosaic'), true)
  assert.equal(isRedactStyle('blur'), true)
  assert.equal(isRedactStyle('solid'), true)
  assert.equal(isRedactStyle('other'), false)
  for (const style of REDACT_STYLES) {
    assert.equal(typeof zh[style.labelKey], 'string')
    assert.equal(typeof en[style.labelKey], 'string')
    assert.equal(typeof ru[style.labelKey], 'string')
  }
  for (const key of ['redact.action', 'redact.menuHint', 'redact.title', 'redact.hint', 'redact.undo', 'redact.clear', 'redact.count']) {
    assert.equal(typeof zh[key], 'string', key)
    assert.equal(typeof en[key], 'string', key)
    assert.equal(typeof ru[key], 'string', key)
  }
})

test('drag rectangles normalize from any direction and clamp to the image', () => {
  assert.deepEqual(normalizeRedactRect(0.75, 0.625, 0.25, 0.125), { x: 0.25, y: 0.125, width: 0.5, height: 0.5 })
  assert.deepEqual(normalizeRedactRect(-0.5, -1, 2, 2), { x: 0, y: 0, width: 1, height: 1 })
  assert.equal(normalizeRedactRect(0.1, 0.1, 0.1 + REDACT_MIN_SIZE / 2, 0.5), null)
  assert.equal(normalizeRedactRect(0.1, 0.1, 0.5, 0.1 + REDACT_MIN_SIZE / 2), null)
  assert.equal(normalizeRedactRect(Number.NaN, 0, 1, 1), null)
  assert.equal(normalizeRedactRect(0.5, 0.5, 0.5, 0.5), null)
})

test('normalized regions map onto clamped integer pixels', () => {
  assert.deepEqual(redactPixelRect(1000, 500, { x: 0.5, y: 0.5, width: 0.25, height: 0.5 }), { x: 500, y: 250, width: 250, height: 250 })
  assert.equal(redactPixelRect(100, 100, { x: -1, y: -1, width: 0.5, height: 0.5 }), null)
  assert.equal(redactPixelRect(100, 100, { x: 1, y: 1, width: 0.2, height: 0.2 }), null)
  assert.equal(redactPixelRect(0, 100, { x: 0, y: 0, width: 1, height: 1 }), null)
})

test('block and blur sizes scale with the selection and keep a minimum', () => {
  assert.equal(redactBlockSize(40, 40), 8)
  assert.equal(redactBlockSize(640, 320), 20)
  assert.equal(redactBlurRadius(40, 40), 4)
  assert.equal(redactBlurRadius(640, 320), 32)
})
