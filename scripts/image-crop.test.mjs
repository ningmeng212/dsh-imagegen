import assert from 'node:assert/strict'
import test from 'node:test'
import { CROP_RATIOS, clampCropFocus, cropRectFor, cropSuffix, gridFocusFromLuminance } from '../src/client/image-crop.ts'

test('cropRectFor returns the largest centred rectangle for each ratio', () => {
  assert.deepEqual(cropRectFor(1600, 900, 1), { x: 350, y: 0, width: 900, height: 900 })
  assert.deepEqual(cropRectFor(900, 1600, 1), { x: 0, y: 350, width: 900, height: 900 })
  assert.deepEqual(cropRectFor(1600, 900, 16 / 9), { x: 0, y: 0, width: 1600, height: 900 })
  const portrait = cropRectFor(1600, 900, 9 / 16)
  assert.equal(portrait.height, 900)
  assert.equal(portrait.width, 506)
  assert.ok(portrait.x >= 0 && portrait.x + portrait.width <= 1600)
})

test('crop focus moves the rectangle within the image bounds', () => {
  const left = cropRectFor(1600, 900, 1, { x: 0, y: 0.5 })
  const right = cropRectFor(1600, 900, 1, { x: 1, y: 0.5 })
  assert.equal(left.x, 0)
  assert.equal(right.x, 700)
  assert.equal(right.x + right.width, 1600)
  assert.deepEqual(clampCropFocus({ x: -5, y: 9 }), { x: 0, y: 1 })
  assert.deepEqual(clampCropFocus(), { x: 0.5, y: 0.5 })
  assert.ok(CROP_RATIOS.every(option => option.ratio > 0 && option.label.includes(':')))
  assert.equal(cropSuffix(CROP_RATIOS[0]), '1x1')
})

test('edge energy focus follows a high-contrast subject', () => {
  const columns = 16
  const rows = 12
  const luminance = new Array(columns * rows).fill(100)
  // Busy bright/dark checker on the right side.
  for (let y = 3; y < 9; y += 1) {
    for (let x = 10; x < 15; x += 1) luminance[y * columns + x] = (x + y) % 2 === 0 ? 255 : 0
  }
  const focus = gridFocusFromLuminance(luminance, columns, rows)
  assert.ok(focus.x > 0.65, `expected right-side focus, got ${JSON.stringify(focus)}`)
  assert.ok(focus.y > 0.25 && focus.y < 0.75)
  assert.deepEqual(gridFocusFromLuminance(new Array(columns * rows).fill(100), columns, rows), { x: 0.5, y: 0.5 })
  assert.deepEqual(gridFocusFromLuminance([], 0, 0), { x: 0.5, y: 0.5 })
})
