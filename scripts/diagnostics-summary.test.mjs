import assert from 'node:assert/strict'
import test from 'node:test'
import { diagnosticAttemptFailed, summarizeDiagnostics } from '../src/client/diagnostics-summary.ts'

function attempt(overrides) {
  return {
    id: 'attempt',
    at: 1000,
    phase: 'generate',
    channel: 'channel-a',
    model: 'model-a',
    mode: 'generate',
    url: 'https://example.test/v1/images',
    method: 'POST',
    durationMs: 100,
    hadAuth: true,
    message: 'ok',
    ...overrides,
  }
}

test('an attempt fails when it carries an error code, failure code or HTTP error', () => {
  assert.equal(diagnosticAttemptFailed(attempt({})), false)
  assert.equal(diagnosticAttemptFailed(attempt({ status: 200 })), false)
  assert.equal(diagnosticAttemptFailed(attempt({ status: 429 })), true)
  assert.equal(diagnosticAttemptFailed(attempt({ errorCode: 'ETIMEDOUT' })), true)
  assert.equal(diagnosticAttemptFailed(attempt({ failureCode: 'failed' })), true)
})

test('summary aggregates attempts by channel and computes queue timings', () => {
  const summary = summarizeDiagnostics([
    attempt({ id: 'a1', at: 1000, channel: 'channel-a', durationMs: 100 }),
    attempt({ id: 'a2', at: 2000, channel: 'channel-a', durationMs: 300, status: 500 }),
    attempt({ id: 'a3', at: 3000, channel: '', durationMs: 200, errorCode: 'ETIMEDOUT' }),
  ], [
    { id: 't1', status: 'completed', request: { channel: 'channel-a', model: 'model-a' }, createdAt: 100, startedAt: 150, finishedAt: 250, error: undefined },
    { id: 't2', status: 'failed', request: { channel: 'channel-b', model: 'model-a' }, createdAt: 200, startedAt: 260, finishedAt: 400, error: 'boom' },
    { id: 't3', status: 'running', request: { channel: 'channel-b', model: 'model-a' }, createdAt: 500, startedAt: 510 },
    { id: 't4', status: 'queued', request: { channel: 'channel-b', model: 'model-a' }, createdAt: 600 },
  ])
  assert.equal(summary.attempts, 3)
  assert.equal(summary.failures, 2)
  assert.equal(summary.successRate, 33)
  assert.equal(summary.averageDurationMs, 200)
  assert.equal(summary.tasks.total, 4)
  assert.equal(summary.tasks.active, 2)
  assert.equal(summary.tasks.completed, 1)
  assert.equal(summary.tasks.failed, 1)
  assert.equal(summary.tasks.averageWaitMs, 40)
  assert.equal(summary.tasks.averageRunMs, 120)
  assert.equal(summary.byChannel.length, 2)
  const channelA = summary.byChannel.find(item => item.channel === 'channel-a')
  assert.deepEqual(channelA, { channel: 'channel-a', attempts: 2, failures: 1, averageDurationMs: 200 })
  assert.equal(summary.byChannel.some(item => item.channel === '—' && item.failures === 1), true)
  assert.equal(summary.recentFailures.length, 3)
  assert.equal(summary.recentFailures[0].id, 'a3')
  assert.equal(summary.recentFailures[1].id, 'a2')
  assert.equal(summary.recentFailures.some(item => item.id === 't2' && item.message === 'boom'), true)
})

test('empty inputs produce null rates and no channel rows', () => {
  const summary = summarizeDiagnostics([], [])
  assert.equal(summary.attempts, 0)
  assert.equal(summary.successRate, null)
  assert.equal(summary.averageDurationMs, null)
  assert.equal(summary.tasks.averageWaitMs, null)
  assert.deepEqual(summary.byChannel, [])
  assert.deepEqual(summary.recentFailures, [])
})
