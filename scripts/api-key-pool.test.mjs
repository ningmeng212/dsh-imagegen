import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiKeyPool, keyCooldownMs, parseApiKeys } from '../src/api-key-pool.ts'

test('parseApiKeys splits common separators and removes duplicates', () => {
  assert.deepEqual(parseApiKeys('key-1, key-2;key-3 key-1，key-4；key-5'), ['key-1', 'key-2', 'key-3', 'key-4', 'key-5'])
  assert.deepEqual(parseApiKeys('  single-key  '), ['single-key'])
  assert.deepEqual(parseApiKeys('  , ;  '), [])
})

test('key cooldowns distinguish rate limits, quota and auth failures', () => {
  assert.equal(keyCooldownMs(429), 60_000)
  assert.equal(keyCooldownMs(402), 120_000)
  assert.equal(keyCooldownMs(401), 300_000)
  assert.equal(keyCooldownMs(403), 300_000)
  assert.equal(keyCooldownMs(500), undefined)
  assert.equal(keyCooldownMs(undefined), undefined)
})

test('key order rotates and moves cooling keys to the back', () => {
  const pool = new ApiKeyPool()
  const secret = 'a,b,c'
  assert.deepEqual(pool.order('channel', secret, 0), ['a', 'b', 'c'])
  assert.deepEqual(pool.order('channel', secret, 0), ['b', 'c', 'a'])
  assert.deepEqual(pool.order('channel', secret, 0), ['c', 'a', 'b'])

  pool.reportFailure('channel', 'a', 429, 1000)
  const ordered = pool.order('channel', secret, 1000)
  assert.equal(ordered.at(-1), 'a')
  assert.equal(pool.cooldownRemaining('channel', 'a', 1000), 60_000)
  assert.equal(pool.cooldownRemaining('channel', 'a', 61_000), 0)
  pool.reset()
  assert.equal(pool.cooldownRemaining('channel', 'a', 1000), 0)
})

test('single-key channels keep the original key unchanged', () => {
  const pool = new ApiKeyPool()
  assert.deepEqual(pool.order('channel', 'solo', 0), ['solo'])
  assert.deepEqual(pool.order('channel', '', 0), [])
})
