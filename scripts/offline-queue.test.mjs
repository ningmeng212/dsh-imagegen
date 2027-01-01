import test from 'node:test'
import assert from 'node:assert/strict'
import { isOnlineSnapshot, offlineQueueAction } from '../src/client/online-status.ts'

test('offlineQueueAction pauses a running queue once when going offline', () => {
  assert.equal(offlineQueueAction(true, false, false), 'none')
  assert.equal(offlineQueueAction(false, false, false), 'pause')
  // Already paused (including auto-paused): nothing more to do while offline.
  assert.equal(offlineQueueAction(false, true, false), 'none')
  assert.equal(offlineQueueAction(false, true, true), 'none')
})

test('offlineQueueAction resumes only a queue this panel paused', () => {
  assert.equal(offlineQueueAction(true, true, true), 'resume')
  // A manual pause stays paused after reconnecting.
  assert.equal(offlineQueueAction(true, true, false), 'none')
  assert.equal(offlineQueueAction(true, false, true), 'none')
})

test('isOnlineSnapshot treats only explicit false as offline', () => {
  assert.equal(isOnlineSnapshot(true), true)
  assert.equal(isOnlineSnapshot(undefined), true)
  assert.equal(isOnlineSnapshot(false), false)
})
