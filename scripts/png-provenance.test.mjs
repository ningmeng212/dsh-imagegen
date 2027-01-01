import assert from 'node:assert/strict'
import test from 'node:test'
import { embedPngMetadata, imageProvenance, readPngMetadata } from '../src/client/png-metadata.ts'
import { PLUGIN_VERSION } from '../src/protocol.ts'

// 1x1 transparent PNG.
const SOURCE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

test('embedPngMetadata round-trips UTF-8 prompt metadata and keeps pixels intact', () => {
  const embedded = embedPngMetadata(SOURCE_PNG, {
    prompt: '雨夜霓虹中的玻璃城市，电影剧照',
    model: 'gpt-image-2.6-sunburst',
    quality: '2k',
    qualityTier: 'high',
    mode: 'text',
    empty: '   ',
    n: 2,
  })
  assert.notDeepEqual([...embedded], [...SOURCE_PNG])
  assert.deepEqual(readPngMetadata(embedded), {
    prompt: '雨夜霓虹中的玻璃城市，电影剧照',
    model: 'gpt-image-2.6-sunburst',
    quality: '2k',
    qualityTier: 'high',
    mode: 'text',
    n: '2',
  })
  // Removing our metadata chunks again gives back the untouched source PNG.
  const stripped = embedPngMetadata(embedded, {})
  assert.deepEqual([...stripped], [...SOURCE_PNG])
})

test('embedPngMetadata replaces previous plugin metadata instead of appending duplicates', () => {
  const first = embedPngMetadata(SOURCE_PNG, { prompt: 'first', model: 'a' })
  const second = embedPngMetadata(first, { prompt: 'second', model: 'b' })
  assert.equal(readPngMetadata(second).prompt, 'second')
  assert.equal(readPngMetadata(second).model, 'b')
  const text = Buffer.from(second).toString('latin1')
  assert.equal(text.split('dsh-imagegen.prompt').length - 1, 1)
})

test('non-PNG bytes pass through unchanged and read as empty metadata', () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
  assert.deepEqual([...embedPngMetadata(jpeg, { prompt: 'x' })], [...jpeg])
  assert.deepEqual(readPngMetadata(jpeg), {})
})

test('imageProvenance keeps useful fields and omits blank values', () => {
  const provenance = imageProvenance(
    { model: 'image-1', channel: '默认', historyId: 'h1', revisedPrompt: '修订', durationMs: 1234.4 },
    { prompt: '提示词', model: 'm-2', size: '16:9', quality: '2k', qualityTier: 'max', detail: 'high', mode: 'edit', n: 3, id: 'h1', createdAt: Date.UTC(2027, 0, 1) },
  )
  assert.equal(provenance.generator, 'dsh-imagegen')
  assert.equal(provenance.prompt, '提示词')
  assert.equal(provenance.model, 'm-2')
  assert.equal(provenance.qualityTier, 'max')
  assert.equal(provenance.n, '3')
  assert.equal(provenance.createdAt, '2027-01-01T00:00:00.000Z')
  assert.equal(provenance.revisedPrompt, '修订')
  assert.equal(provenance.durationMs, '1234')
  assert.equal(provenance.version, PLUGIN_VERSION)
  assert.equal('channelId' in provenance, false)
})
