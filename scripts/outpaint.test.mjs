import test from 'node:test'
import assert from 'node:assert/strict'
import { OUTPAINT_RATIOS, outpaintMaskRect, outpaintPlan, parseOutpaintRatio } from '../src/client/outpaint.ts'
import { GENERATION_SIZES } from '../src/client/generation-settings.ts'

test('parses target ratios and rejects malformed values', () => {
  assert.equal(parseOutpaintRatio('16:9'), 16 / 9)
  assert.equal(parseOutpaintRatio(' 4:3 '), 4 / 3)
  assert.equal(parseOutpaintRatio('0:1'), undefined)
  assert.equal(parseOutpaintRatio('wide'), undefined)
})

test('expands the shorter side and centers the original', () => {
  const plan = outpaintPlan(1000, 1000, '16:9')
  assert.deepEqual({ width: plan?.width, height: plan?.height, x: plan?.x, y: plan?.y, expanded: plan?.expanded }, { width: 1778, height: 1000, x: 389, y: 0, expanded: true })
  const tall = outpaintPlan(1600, 900, '4:3')
  assert.deepEqual({ width: tall?.width, height: tall?.height, x: tall?.x, y: tall?.y, expanded: tall?.expanded }, { width: 1600, height: 1200, x: 0, y: 150, expanded: true })
})

test('reports no expansion when the source already has the target ratio', () => {
  const plan = outpaintPlan(1024, 1024, '1:1')
  assert.equal(plan?.expanded, false)
  assert.equal(plan?.width, 1024)
  assert.equal(plan?.height, 1024)
})

test('handles invalid source dimensions and exposes the supported ratios', () => {
  assert.equal(outpaintPlan(0, 100, '1:1'), undefined)
  assert.equal(outpaintPlan(100, -1, '1:1'), undefined)
  assert.deepEqual([...OUTPAINT_RATIOS], ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'])
})

test('mask protects the original and exposes only the expanded border', () => {
  const plan = outpaintPlan(1000, 1000, '16:9')
  assert.deepEqual(outpaintMaskRect(plan), { x: 389, y: 0, width: 1000, height: 1000 })
  assert.ok(outpaintMaskRect(plan).x > 0)
  assert.ok(outpaintMaskRect(plan).width < plan.width)
})

test('every outpaint ratio is a valid generation output size', () => {
  for (const ratio of OUTPAINT_RATIOS) assert.ok(GENERATION_SIZES.includes(ratio), ratio)
})
