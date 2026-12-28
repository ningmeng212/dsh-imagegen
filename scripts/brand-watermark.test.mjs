import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_WATERMARK_OPTIONS,
  normalizeWatermarkOptions,
  watermarkedImage,
  watermarkPlacements,
  WATERMARK_POSITIONS,
} from '../src/client/brand-watermark.ts'

test('defaults and clamping produce valid options', () => {
  assert.deepEqual(DEFAULT_WATERMARK_OPTIONS, { position: 'bottom-right', opacity: 0.75, size: 0.04 })
  assert.deepEqual(WATERMARK_POSITIONS, ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'center', 'tile'])
  assert.deepEqual(normalizeWatermarkOptions({ text: '  © Brand  ', position: 'center', opacity: 9, size: 0 }), {
    text: '© Brand', position: 'center', opacity: 1, size: 0.015,
  })
})

test('corner and center placements stay inside the image', () => {
  const [topLeft] = watermarkPlacements(1000, 800, 120, 32, 'top-left')
  const [topRight] = watermarkPlacements(1000, 800, 120, 32, 'top-right')
  const [bottomLeft] = watermarkPlacements(1000, 800, 120, 32, 'bottom-left')
  const [bottomRight] = watermarkPlacements(1000, 800, 120, 32, 'bottom-right')
  const [center] = watermarkPlacements(1000, 800, 120, 32, 'center')
  assert.ok(topLeft.x < center.x && topLeft.y < center.y)
  assert.ok(topRight.x > center.x && topRight.y < center.y)
  assert.ok(bottomLeft.x < center.x && bottomLeft.y > center.y)
  assert.ok(bottomRight.x > center.x && bottomRight.y > center.y)
  assert.deepEqual(center, { x: 500, y: 400 })
  assert.ok(topLeft.x - 60 >= 0 && topRight.x + 60 <= 1000)
  assert.ok(topLeft.y - 16 >= 0 && bottomLeft.y + 16 <= 800)
})

test('tile mode covers the image with a regular grid', () => {
  const points = watermarkPlacements(1200, 900, 80, 24, 'tile')
  assert.ok(points.length > 1)
  assert.ok(points.every(point => point.x >= 0 && point.x <= 1200 && point.y >= 0 && point.y <= 900))
  const xs = new Set(points.map(point => Math.round(point.x)))
  const ys = new Set(points.map(point => Math.round(point.y)))
  assert.ok(xs.size > 1 && ys.size > 1)
})

test('watermarkedImage wraps PNG data URLs and rejects invalid input', () => {
  const image = watermarkedImage('data:image/png;base64,AAAA', 320, 200)
  assert.deepEqual(image, { b64: 'AAAA', mime: 'image/png', width: 320, height: 200 })
  assert.throws(() => watermarkedImage('not-a-data-url', 1, 1))
})
