import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MULTITURN_INSTRUCTION_MAX,
  MULTITURN_MAX_ROUNDS,
  appendMultiTurnRound,
  buildMultiTurnRequest,
  createMultiTurnRound,
  validateMultiTurnInstruction,
} from '../src/client/multiturn-edit.ts'

const image = {
  b64: 'QUJD',
  mime: 'image/png',
  model: 'gpt-image-2.6-sunburst',
  historyId: 'history-1',
  historyImageIndex: 2,
}

test('buildMultiTurnRequest sends only the newest image with edit settings', () => {
  const request = buildMultiTurnRequest(image, '  add a red scarf  ', {
    model: 'gpt-image-2.6-sunburst', size: '1:1', quality: '2k', qualityTier: 'high', detail: 'high', channelId: 'ch-1',
  })
  assert.equal(request.mode, 'edit')
  assert.equal(request.model, 'gpt-image-2.6-sunburst')
  assert.equal(request.prompt, 'add a red scarf')
  assert.equal(request.size, '1:1')
  assert.equal(request.quality, '2k')
  assert.equal(request.qualityTier, 'high')
  assert.equal(request.detail, 'high')
  assert.equal(request.channelId, 'ch-1')
  assert.equal(request.n, 1)
  assert.equal(request.noCache, true)
  assert.equal(request.image, 'data:image/png;base64,QUJD')
  assert.equal(request.parentId, 'history-1')
  assert.equal(request.parentImageIndex, 2)
  assert.equal('images' in request, false)
})

test('buildMultiTurnRequest omits unset optional fields', () => {
  const request = buildMultiTurnRequest({ b64: 'QUJD', mime: 'image/jpeg' }, 'brighten', {
    model: 'm', size: 'auto', quality: 'auto', qualityTier: '', detail: '', channelId: '',
  })
  assert.equal(request.image, 'data:image/jpeg;base64,QUJD')
  assert.equal('qualityTier' in request, false)
  assert.equal('channelId' in request, false)
  assert.equal('autoRoute' in request, false)
  assert.equal('parentId' in request, false)
  assert.equal(request.detail, '')

  const routed = buildMultiTurnRequest(image, 'edit', { model: 'auto', size: 'auto', quality: 'auto', autoRoute: true })
  assert.equal(routed.autoRoute, true)
})

test('validateMultiTurnInstruction trims and enforces the length limit', () => {
  assert.equal(validateMultiTurnInstruction('   '), 'empty')
  assert.equal(validateMultiTurnInstruction('make it warmer'), undefined)
  assert.equal(validateMultiTurnInstruction('a'.repeat(MULTITURN_INSTRUCTION_MAX)), undefined)
  assert.equal(validateMultiTurnInstruction('a'.repeat(MULTITURN_INSTRUCTION_MAX + 1)), 'too-long')
})

test('rounds keep unique ids and only the latest 12 turns', () => {
  const first = createMultiTurnRound('', image, 1000, 'initial')
  assert.equal(first.id, 'initial')
  assert.equal(first.previewSrc, 'data:image/png;base64,QUJD')
  assert.equal(first.prompt, '')

  let rounds = [first]
  for (let index = 1; index <= MULTITURN_MAX_ROUNDS + 2; index += 1) {
    rounds = appendMultiTurnRound(rounds, createMultiTurnRound(`turn ${index}`, image, 1000 + index))
  }
  assert.equal(MULTITURN_MAX_ROUNDS, 12)
  assert.equal(rounds.length, 12)
  assert.equal(rounds[0].prompt, 'turn 3')
  assert.equal(rounds[11].prompt, 'turn 14')
  assert.equal(new Set(rounds.map(round => round.id)).size, 12)
})
