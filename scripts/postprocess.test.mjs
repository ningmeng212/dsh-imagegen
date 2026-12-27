import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampExportQuality, clampExportScale, exportExtensionFor, exportFilename, exportMimeFor, scaledDimensions,
} from '../src/client/image-postprocess.ts'
import { crc32, createZipStore } from '../src/zip-store.ts'

test('export limits and format helpers are stable for bad and boundary input', () => {
  assert.equal(clampExportQuality(Number.NaN), 0.92)
  assert.equal(clampExportQuality(0), 0.1)
  assert.equal(clampExportQuality(4), 1)
  assert.equal(clampExportScale(Number.POSITIVE_INFINITY), 1)
  assert.equal(clampExportScale(0.01), 0.1)
  assert.equal(clampExportScale(9), 4)
  assert.equal(exportMimeFor('original', 'image/gif'), 'image/gif')
  assert.equal(exportMimeFor('jpeg', 'image/png'), 'image/jpeg')
  assert.equal(exportExtensionFor('image/jpeg; charset=binary'), 'jpg')
  assert.equal(exportExtensionFor('image/webp'), 'webp')
  assert.equal(exportExtensionFor('image/avif'), 'png')
})

test('scaled dimensions round and never collapse to zero', () => {
  assert.deepEqual(scaledDimensions(1024, 512, 0.5), { width: 512, height: 256 })
  assert.deepEqual(scaledDimensions(1025, 513, 0.5), { width: 513, height: 257 })
  assert.deepEqual(scaledDimensions(10, 10, 0.01), { width: 1, height: 1 })
  assert.deepEqual(scaledDimensions(0, -2, 2), { width: 2, height: 2 })
})

test('export filenames drop unsafe characters and use the output extension', () => {
  assert.equal(exportFilename('a/b\\c:d*e?"f<g>h|i', 'image/jpeg'), 'a-b-c-d-e-f-g-h-i.jpg')
  assert.equal(exportFilename('  ...  ', 'image/webp'), 'dsh-imagegen.webp')
  assert.equal(exportFilename('x'.repeat(120), 'image/png'), `${'x'.repeat(80)}.png`)
})

test('CRC-32 matches the canonical check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
})

test('ZIP archive stores data verbatim, deduplicates names and writes an EOCD record', () => {
  const first = new TextEncoder().encode('first image bytes')
  const second = new TextEncoder().encode('second image bytes')
  const zip = createZipStore([
    { name: 'photo.png', data: first },
    { name: 'photo.png', data: second },
  ])
  const view = new DataView(zip.buffer)
  assert.equal(view.getUint32(0, true), 0x04034b50)
  const end = zip.length - 22
  assert.equal(view.getUint32(end, true), 0x06054b50)
  assert.equal(view.getUint16(end + 10, true), 2)
  const text = new TextDecoder().decode(zip)
  assert.equal(text.includes('photo.png'), true)
  assert.equal(text.includes('photo-2.png'), true)
  assert.equal(text.includes('first image bytes'), true)
  assert.equal(text.includes('second image bytes'), true)
})

test('empty ZIP is just an end-of-central-directory record', () => {
  const zip = createZipStore([])
  assert.equal(zip.length, 22)
  assert.equal(new DataView(zip.buffer).getUint32(0, true), 0x06054b50)
})

