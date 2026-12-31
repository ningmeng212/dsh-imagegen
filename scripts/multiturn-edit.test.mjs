import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MULTITURN_INSTRUCTION_MAX,
  MULTITURN_MAX_ROUNDS,
  appendMultiTurnBranch,
  appendMultiTurnRound,
  buildMultiTurnRequest,
  createMultiTurnRound,
  multiTurnBranchPaths,
  multiTurnLeaves,
  multiTurnPath,
  resolveMultiTurnBranchPair,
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

test('branches keep sibling paths and switch between leaves without losing turns', () => {
  const initial = createMultiTurnRound('', image, 1000, 'initial')
  const first = createMultiTurnRound('red scarf', image, 2000, 'turn-1', 'initial')
  const second = createMultiTurnRound('blue hat', image, 3000, 'turn-2', 'turn-1')
  let rounds = appendMultiTurnBranch([initial], first)
  rounds = appendMultiTurnBranch(rounds, second)
  assert.equal(rounds.length, 3)

  const branch = createMultiTurnRound('green jacket', image, 4000, 'turn-2b', 'turn-1')
  rounds = appendMultiTurnBranch(rounds, branch)
  assert.deepEqual(multiTurnPath(rounds, 'turn-2b').map(round => round.id), ['initial', 'turn-1', 'turn-2b'])
  assert.deepEqual(multiTurnPath(rounds, 'turn-2').map(round => round.id), ['initial', 'turn-1', 'turn-2'])
  assert.deepEqual(multiTurnLeaves(rounds).map(round => round.id), ['turn-2', 'turn-2b'])
  assert.deepEqual(multiTurnBranchPaths(rounds).map(branch => ({
    leafId: branch.leafId,
    ids: branch.path.map(round => round.id),
  })), [
    { leafId: 'turn-2', ids: ['initial', 'turn-1', 'turn-2'] },
    { leafId: 'turn-2b', ids: ['initial', 'turn-1', 'turn-2b'] },
  ])
  const leafRounds = multiTurnLeaves(rounds)
  assert.deepEqual(resolveMultiTurnBranchPair(leafRounds), { a: 'turn-2', b: 'turn-2b' })
  assert.deepEqual(resolveMultiTurnBranchPair(leafRounds, 'turn-2b', undefined), { a: 'turn-2b', b: 'turn-2' })
  assert.deepEqual(resolveMultiTurnBranchPair(leafRounds, 'missing', 'turn-2b'), { a: 'turn-2', b: 'turn-2b' })
  assert.deepEqual(resolveMultiTurnBranchPair(leafRounds, 'turn-2', 'turn-2'), { a: 'turn-2', b: 'turn-2b' })
  assert.equal(resolveMultiTurnBranchPair([first]), undefined)

  const third = createMultiTurnRound('with a bag', image, 5000, 'turn-3b', 'turn-2b')
  assert.deepEqual(multiTurnPath(rounds, 'missing'), [])
  rounds = appendMultiTurnBranch(rounds, third)
  assert.deepEqual(multiTurnLeaves(rounds).map(round => round.id), ['turn-2', 'turn-3b'])
  assert.deepEqual(multiTurnBranchPaths(rounds).map(branch => branch.leafId), ['turn-2', 'turn-3b'])

  const deep = [initial]
  let parentId = 'initial'
  for (let index = 1; index < MULTITURN_MAX_ROUNDS; index += 1) {
    const round = createMultiTurnRound(`turn ${index}`, image, 6000 + index, `deep-${index}`, parentId)
    deep.push(round)
    parentId = round.id
  }
  const rejected = appendMultiTurnBranch(deep, createMultiTurnRound('too deep', image, 9999, 'deep-extra', parentId))
  assert.equal(rejected.length, MULTITURN_MAX_ROUNDS)
})
