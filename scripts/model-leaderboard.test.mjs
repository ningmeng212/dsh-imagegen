import test from 'node:test'
import assert from 'node:assert/strict'
import { modelLeaderboard, UNKNOWN_MODEL } from '../src/client/model-leaderboard.ts'

function image(durationMs) {
  return { b64: '', mime: 'image/png', ...(durationMs === undefined ? {} : { durationMs }) }
}

function run(model, createdAt, images, extra = {}) {
  return { model, createdAt, images, ...extra }
}

test('leaderboard ranks models by gallery adoption then volume inside the period', () => {
  const now = new Date(2026, 4, 20, 12)
  const entries = [
    run('alpha', new Date(2026, 4, 18).getTime(), [image(1000), image(3000)]),
    run('beta', new Date(2026, 4, 17).getTime(), [image(), image(), image()]),
    run('alpha', new Date(2026, 3, 20).getTime(), [image(9000)]),
  ]
  const gallery = [
    run('alpha', new Date(2026, 4, 19).getTime(), [image()]),
    run('beta', new Date(2026, 4, 18).getTime(), [image()]),
  ]
  const week = modelLeaderboard(entries, gallery, 'week', now)
  assert.equal(week.length, 2)
  assert.equal(week[0].model, 'alpha')
  assert.equal(week[0].runs, 1)
  assert.equal(week[0].images, 2)
  assert.equal(week[0].averageDurationMs, 2000)
  assert.equal(week[0].galleryImages, 1)
  assert.equal(week[0].adoptionRate, 0.5)
  assert.equal(week[1].model, 'beta')
  assert.equal(week[1].averageDurationMs, null)
  assert.equal(week[1].adoptionRate, 1 / 3)
  assert.equal(week[0].runs, 1)
})

test('leaderboard excludes old entries from the period but keeps month and unknown models', () => {
  const now = new Date(2026, 4, 20, 12)
  const entries = [
    run('alpha', new Date(2026, 4, 2).getTime(), [image(5000)]),
    run('', new Date(2026, 4, 19).getTime(), [image(100)]),
  ]
  const month = modelLeaderboard(entries, [], 'month', now)
  assert.equal(month.length, 2)
  assert.ok(month.some(row => row.model === UNKNOWN_MODEL))
  const alpha = month.find(row => row.model === 'alpha')
  assert.equal(alpha.averageDurationMs, 5000)
  assert.equal(alpha.adoptionRate, 0)
})

test('leaderboard ignores cached and invalid durations', () => {
  const now = new Date(2026, 4, 20, 12)
  const entries = [run('alpha', now.getTime(), [image(0), image(-5), image(Number.NaN), { b64: '', mime: 'image/png', durationMs: 2000, cached: true }])]
  const [row] = modelLeaderboard(entries, [], 'week', now)
  assert.equal(row.averageDurationMs, null)
  assert.equal(row.images, 4)
})

test('leaderboard returns an empty list when there are no runs', () => {
  assert.deepEqual(modelLeaderboard([], [], 'week', new Date()), [])
})
