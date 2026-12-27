import assert from 'node:assert/strict'
import test from 'node:test'
import { buildHistoryRerunRequest, historyEntriesToRerun } from '../src/client/history-rerun.ts'

function entry(overrides = {}) {
  return {
    id: 'entry-1',
    prompt: 'a red fox in snow',
    mode: 'text',
    model: 'old-model',
    channelId: 'channel-a',
    size: '3:4',
    quality: '2k',
    n: 2,
    detail: 'high',
    categoryId: 'cat-1',
    refName: 'fox-ref',
    ...overrides,
  }
}

test('thread groups rerun only the newest version; other groups rerun every entry', () => {
  const newest = entry({ id: 'newest', prompt: 'newest prompt' })
  const older = entry({ id: 'older', prompt: 'older prompt' })
  assert.deepEqual(historyEntriesToRerun({ kind: 'thread', entries: [newest, older] }), [newest])
  assert.deepEqual(historyEntriesToRerun({ kind: 'comparison', entries: [newest, older] }), [newest, older])
  assert.deepEqual(historyEntriesToRerun({ kind: 'single', entries: [] }), [])
})

test('text rerun preserves model, prompt, parameters and destination', () => {
  const request = buildHistoryRerunRequest(entry(), { model: 'new-model', channelId: 'channel-b' })
  assert.deepEqual(request, {
    mode: 'text',
    model: 'new-model',
    noCache: true,
    channelId: 'channel-b',
    prompt: 'a red fox in snow',
    size: '3:4',
    quality: '2k',
    n: 2,
    detail: 'high',
    categoryId: 'cat-1',
    refName: 'fox-ref',
  })
  assert.equal('image' in request, false)
})

test('edit rerun splits references and keeps exact ancestry for a single run', () => {
  const request = buildHistoryRerunRequest(
    entry({
      mode: 'edit',
      refName: '',
      parentId: 'parent-1',
      parentImageIndex: 1,
    }),
    { model: 'old-model', channelId: '' },
    { referenceImages: ['data:image/png;base64,a', 'data:image/png;base64,b', 'data:image/png;base64,c'] },
  )
  assert.equal(request.image, 'data:image/png;base64,a')
  assert.deepEqual(request.images, ['data:image/png;base64,b', 'data:image/png;base64,c'])
  assert.equal(request.parentId, 'parent-1')
  assert.equal(request.parentImageIndex, 1)
  assert.equal('channelId' in request, false)
  assert.equal('refName' in request, false)
})

test('multi-model comparison rerun omits ancestry so models stay a comparison group', () => {
  const request = buildHistoryRerunRequest(
    entry({ mode: 'edit', parentId: 'parent-1', parentImageIndex: 0 }),
    { model: 'model-a', channelId: 'channel-a' },
    {
      referenceImages: ['data:image/png;base64,a'],
      comparisonId: 'comparison-1',
      comparisonModels: ['model-a', 'model-b'],
      preserveProvenance: false,
    },
  )
  assert.equal('parentId' in request, false)
  assert.equal('parentImageIndex' in request, false)
  assert.equal(request.comparisonId, 'comparison-1')
  assert.deepEqual(request.comparisonModels, ['model-a', 'model-b'])
})
