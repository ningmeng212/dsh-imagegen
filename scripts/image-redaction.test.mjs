import test from 'node:test'
import assert from 'node:assert/strict'
import { redactPixels, redactedImage } from '../src/client/image-redaction.ts'

function rgba(width, height, color) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < width * height; index += 1) {
    data.set(color, index * 4)
  }
  return data
}

function mask(width, height, alpha) {
  const data = new Uint8Array(width * height * 4).fill(255)
  for (let index = 0; index < width * height; index += 1) data[index * 4 + 3] = alpha[index] ?? 255
  return data
}

test('redactPixels averages masked blocks and keeps untouched pixels intact', () => {
  const width = 4
  const height = 2
  const pixels = rgba(width, height, [200, 100, 50, 255])
  pixels.set([10, 20, 30, 255], 0)
  pixels.set([30, 40, 50, 255], 4)
  const alpha = new Array(width * height).fill(255)
  alpha[0] = 0
  alpha[1] = 0
  const result = redactPixels(pixels, mask(width, height, alpha), width, height, 2)
  assert.deepEqual([...result.slice(0, 4)], [20, 30, 40, 255])
  assert.deepEqual([...result.slice(4, 8)], [20, 30, 40, 255])
  assert.deepEqual([...result.slice(8, 12)], [200, 100, 50, 255])
})

test('redactPixels works in small blocks at the image edge', () => {
  const width = 3
  const height = 1
  const pixels = rgba(width, height, [0, 0, 0, 255])
  pixels.set([255, 0, 0, 255], 0)
  pixels.set([0, 255, 0, 255], 4)
  const result = redactPixels(pixels, mask(width, height, [0, 0, 255]), width, height, 2)
  assert.deepEqual([...result.slice(0, 4)], [128, 128, 0, 255])
  assert.deepEqual([...result.slice(4, 8)], [128, 128, 0, 255])
  assert.deepEqual([...result.slice(8, 12)], [0, 0, 0, 255])
})

test('redactPixels rejects a mismatched mask', () => {
  assert.throws(() => redactPixels(rgba(1, 1, [1, 2, 3, 255]), new Uint8Array(0), 1, 1), /Mask does not match/)
})

test('redactedImage validates PNG data URLs', () => {
  const image = redactedImage('data:image/png;base64,AAAA', 2, 3)
  assert.equal(image.mime, 'image/png')
  assert.equal(image.b64, 'AAAA')
  assert.equal(image.width, 2)
  assert.throws(() => redactedImage('not-a-data-url', 1, 1), /invalid/)
})
