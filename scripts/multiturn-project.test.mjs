import assert from 'node:assert/strict'
import test from 'node:test'
import { createMultiTurnRound } from '../src/client/multiturn-edit.ts'
import {
  MULTITURN_PROJECT_ERRORS,
  MULTITURN_PROJECT_FORMAT,
  MULTITURN_PROJECT_VERSION,
  exportMultiTurnProject,
  multiTurnBranchArchive,
  parseMultiTurnProject,
} from '../src/client/multiturn-project.ts'

const base = { model: 'test-model', size: '1024x1024', quality: 'high', qualityTier: 'high' }

function image(label) {
  return { b64: Buffer.from(label).toString('base64'), mime: 'image/png', model: 'test-model' }
}

function tree() {
  const root = createMultiTurnRound('', image('root'), 100, 'r1')
  const branchA = createMultiTurnRound('make the sky blue', image('sky'), 200, 'r2', 'r1')
  const branchB = createMultiTurnRound('make it night', image('night'), 300, 'r3', 'r1')
  return { root, branchA, branchB, rounds: [root, branchA, branchB] }
}

test('project export and import round-trips branches without duplicating preview data', () => {
  const { rounds } = tree()
  const text = exportMultiTurnProject(rounds, 'r2', base, 12345)
  assert.equal(text.includes('previewSrc'), false)
  const parsed = parseMultiTurnProject(text)
  assert.equal(parsed.exportedAt, 12345)
  assert.deepEqual(parsed.base, base)
  assert.equal(parsed.activeId, 'r2')
  assert.equal(parsed.rounds.length, 3)
  assert.equal(parsed.rounds[1].parentId, 'r1')
  assert.equal(parsed.rounds[2].parentId, 'r1')
  assert.ok(parsed.rounds[0].previewSrc.startsWith('data:image/png;base64,'))
  assert.equal(Buffer.from(parsed.rounds[2].image.b64, 'base64').toString(), 'night')
})

test('project import falls back to a leaf for an unknown active id', () => {
  const { rounds } = tree()
  const raw = JSON.parse(exportMultiTurnProject(rounds, null, base, 1))
  assert.equal(raw.format, MULTITURN_PROJECT_FORMAT)
  assert.equal(raw.version, MULTITURN_PROJECT_VERSION)
  raw.activeId = 'missing'
  const parsed = parseMultiTurnProject(JSON.stringify(raw))
  assert.equal(parsed.activeId, 'r3')
})

test('project import rejects malformed graphs and images', () => {
  const { rounds } = tree()
  const raw = JSON.parse(exportMultiTurnProject(rounds, 'r2', base, 1))
  const cycle = {
    ...raw,
    rounds: [
      { ...raw.rounds[0], parentId: 'r2' },
      { ...raw.rounds[1], parentId: 'r1' },
    ],
  }
  assert.throws(() => parseMultiTurnProject(JSON.stringify(cycle)), new RegExp(MULTITURN_PROJECT_ERRORS.invalid))
  const detached = { ...raw, rounds: [{ ...raw.rounds[0], id: 'root2' }, { ...raw.rounds[1], parentId: 'missing' }] }
  assert.throws(() => parseMultiTurnProject(JSON.stringify(detached)), new RegExp(MULTITURN_PROJECT_ERRORS.invalid))
  const badImage = { ...raw, rounds: [{ ...raw.rounds[0], image: { b64: '', mime: 'image/png' } }] }
  assert.throws(() => parseMultiTurnProject(JSON.stringify(badImage)), new RegExp(MULTITURN_PROJECT_ERRORS.invalid))
  assert.throws(() => parseMultiTurnProject('{not json'), new RegExp(MULTITURN_PROJECT_ERRORS.invalid))
})

test('all-branch archive includes one directory per leaf and a manifest', () => {
  const { rounds } = tree()
  const archive = multiTurnBranchArchive(rounds, base, 777)
  assert.equal(archive.manifest.format, 'dsh-imagegen-multiturn-archive')
  assert.equal(archive.manifest.exportedAt, 777)
  assert.equal(archive.manifest.branches.length, 2)
  assert.equal(archive.manifest.branches[0].leafId, 'r2')
  assert.equal(archive.manifest.branches[1].leafId, 'r3')
  assert.equal(archive.files.length, 4)
  assert.ok(archive.files.every(file => /^branch-0[12]\/turn-0[12]-r[123]\.png$/.test(file.name)))
  assert.deepEqual(archive.manifest.branches.map(branch => branch.prompt), ['make the sky blue', 'make it night'])
  const shared = archive.files.find(file => file.name === 'branch-01/turn-01-r1.png')
  assert.equal(Buffer.from(shared.data).toString(), 'root')
})
