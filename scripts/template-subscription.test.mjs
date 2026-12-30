import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_TEMPLATE_SUBSCRIPTIONS,
  TEMPLATE_SUBSCRIPTIONS_KEY,
  TemplateSubscriptionError,
  cacheSubscriptionBundle,
  getCachedSubscriptionBundle,
  loadTemplateSubscriptionCache,
  loadTemplateSubscriptions,
  markSubscriptionImported,
  normalizeTemplateSubscriptionUrl,
  recordSubscriptionCheck,
  recordSubscriptionError,
  removeCachedSubscriptionBundle,
  removeTemplateSubscription,
  saveTemplateSubscriptions,
  subscriptionChecksum,
  subscriptionNameFromUrl,
  upsertTemplateSubscription,
} from '../src/client/template-subscriptions.ts'

function memoryStorage() {
  const values = new Map()
  return {
    get length() { return values.size },
    key(index) { return [...values.keys()][index] ?? null },
    getItem(key) { return values.get(key) ?? null },
    setItem(key, value) { values.set(key, value) },
    removeItem(key) { values.delete(key) },
    clear() { values.clear() },
  }
}

test('subscription URL is normalized and deduplicated', () => {
  const now = 100
  const first = upsertTemplateSubscription([], '  https://example.com/packs/studio.json#frag  ', now)
  assert.equal(first.created, true)
  assert.equal(first.subscription.id, 'https://example.com/packs/studio.json')
  assert.equal(first.subscription.url, 'https://example.com/packs/studio.json')
  assert.equal(first.subscription.name, 'studio')
  assert.equal(first.subscription.status, 'never')
  assert.equal(first.subscription.addedAt, now)

  const again = upsertTemplateSubscription(first.subscriptions, 'https://example.com/packs/studio.json', now + 5)
  assert.equal(again.created, false)
  assert.equal(again.subscriptions.length, 1)
  assert.equal(again.subscription.addedAt, now)
})

test('subscription URL validation mirrors shared bundle rules', () => {
  assert.throws(() => normalizeTemplateSubscriptionUrl('file:///tmp/a.json'))
  assert.throws(() => normalizeTemplateSubscriptionUrl('https://user:pass@example.com/a.json'))
  assert.throws(() => normalizeTemplateSubscriptionUrl(''), /url/i)
})

test('subscription count is capped', () => {
  let list = []
  for (let index = 0; index < MAX_TEMPLATE_SUBSCRIPTIONS; index += 1) {
    list = upsertTemplateSubscription(list, `https://example.com/${index}.json`).subscriptions
  }
  assert.equal(list.length, MAX_TEMPLATE_SUBSCRIPTIONS)
  assert.throws(
    () => upsertTemplateSubscription(list, 'https://example.com/overflow.json'),
    error => error instanceof TemplateSubscriptionError && error.code === 'limit',
  )
})

test('subscriptions persist, tolerate bad data, and cap on load', () => {
  const storage = memoryStorage()
  storage.setItem(TEMPLATE_SUBSCRIPTIONS_KEY, '{"not":"an array"}')
  assert.deepEqual(loadTemplateSubscriptions(storage), [])

  const valid = upsertTemplateSubscription([], 'https://example.com/pack.json', 42).subscriptions
  const loaded = JSON.parse(JSON.stringify(valid))
  loaded.push({ ...loaded[0] }, { url: 'not-a-url' }, { url: 'https://example.com/other.json', name: 'Other', status: 'bogus' })
  storage.setItem(TEMPLATE_SUBSCRIPTIONS_KEY, JSON.stringify(loaded))
  const parsed = loadTemplateSubscriptions(storage)
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0]?.id, 'https://example.com/pack.json')
  assert.equal(parsed[1]?.name, 'Other')
  assert.equal(parsed[1]?.status, 'never')

  const saved = saveTemplateSubscriptions(storage, parsed)
  assert.equal(saved, true)
  assert.deepEqual(loadTemplateSubscriptions(storage), parsed)
})

test('bundle cache round-trips and removes independent entries', () => {
  const storage = memoryStorage()
  assert.equal(cacheSubscriptionBundle(storage, 'https://example.com/a.json', '{"a":1}'), true)
  assert.equal(cacheSubscriptionBundle(storage, 'https://example.com/b.json', '{"b":2}'), true)
  assert.equal(getCachedSubscriptionBundle(storage, 'https://example.com/a.json'), '{"a":1}')
  assert.deepEqual(loadTemplateSubscriptionCache(storage), {
    'https://example.com/a.json': '{"a":1}',
    'https://example.com/b.json': '{"b":2}',
  })
  removeCachedSubscriptionBundle(storage, 'https://example.com/a.json')
  assert.equal(getCachedSubscriptionBundle(storage, 'https://example.com/a.json'), undefined)
  assert.equal(getCachedSubscriptionBundle(storage, 'https://example.com/b.json'), '{"b":2}')

  storage.setItem('dsh-imagegen.template-subscription-cache.v1', '[]')
  assert.deepEqual(loadTemplateSubscriptionCache(storage), {})
})

test('check status compares against the last imported checksum', () => {
  const base = upsertTemplateSubscription([], 'https://example.com/pack.json').subscription
  const checked = recordSubscriptionCheck(base, 'aaa', 10)
  assert.equal(checked.status, 'update')
  assert.equal(checked.lastSeenChecksum, 'aaa')
  assert.equal(checked.lastCheckedAt, 10)

  const imported = markSubscriptionImported(checked, 'aaa', 20)
  assert.equal(imported.status, 'latest')
  assert.equal(imported.importedChecksum, 'aaa')
  assert.equal(imported.lastImportedAt, 20)
  assert.equal(subscriptionChecksum(imported), 'aaa')

  const newer = recordSubscriptionCheck(imported, 'bbb', 30)
  assert.equal(newer.status, 'update')

  const failed = recordSubscriptionError(imported, 'timeout', 40)
  assert.equal(failed.status, 'error')
  assert.equal(failed.error, 'timeout')
  assert.equal(failed.lastCheckedAt, 40)
  assert.equal(subscriptionChecksum(failed), 'aaa')
})

test('removing a subscription keeps other sources', () => {
  const list = upsertTemplateSubscription(
    upsertTemplateSubscription([], 'https://example.com/a.json').subscriptions,
    'https://example.com/b.json',
  ).subscriptions
  const next = removeTemplateSubscription(list, 'https://example.com/a.json')
  assert.deepEqual(next.map(item => item.id), ['https://example.com/b.json'])
  assert.equal(subscriptionNameFromUrl('https://example.com/a/b/my%20pack.json'), 'my pack')
})
