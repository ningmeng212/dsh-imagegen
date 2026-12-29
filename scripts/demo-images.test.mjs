import test from 'node:test'
import assert from 'node:assert/strict'
import { DEMO_IMAGE_LIMIT, demoDimensions, demoImageSvg, escapeDemoXml, wrapDemoPrompt } from '../src/client/demo-images.ts'

test('keeps aspect ratio and bounds local demo dimensions', () => {
  assert.deepEqual(demoDimensions('512x768'), { width: 512, height: 768 })
  assert.deepEqual(demoDimensions('2048x1024'), { width: 1024, height: 512 })
  assert.deepEqual(demoDimensions('auto'), { width: 1024, height: 1024 })
  assert.deepEqual(demoDimensions('0x100'), { width: 1024, height: 1024 })
})

test('wraps prompts into at most four lines', () => {
  assert.deepEqual(wrapDemoPrompt('short prompt', 8, 4), ['short pr', 'ompt'])
  assert.deepEqual(wrapDemoPrompt('abcdefghij', 4, 2), ['abcd', 'efgh'])
  assert.deepEqual(wrapDemoPrompt('', 10, 4), [''])
  assert.equal(wrapDemoPrompt('one\ntwo\nthree', 10, 2).length, 2)
})

test('escapes XML attributes and text', () => {
  assert.equal(escapeDemoXml(`a & <b> "c" 'd'`), 'a &amp; &lt;b&gt; &quot;c&quot; &apos;d&apos;')
})

test('renders a deterministic SVG with dimensions, index and escaped prompt', () => {
  const svg = demoImageSvg({ prompt: '猫 & 日落', width: 640, height: 480, index: 1, total: DEMO_IMAGE_LIMIT, label: '本地演示' })
  assert.match(svg, /width="640" height="480"/)
  assert.match(svg, /猫 &amp; 日落/)
  assert.match(svg, /2 \/ 4/)
  assert.match(svg, /本地演示/)
  const other = demoImageSvg({ prompt: '猫 & 日落', width: 640, height: 480, index: 2, total: DEMO_IMAGE_LIMIT, label: '本地演示' })
  assert.notEqual(svg, other)
})
