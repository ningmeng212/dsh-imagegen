import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_TEMPLATE_SUBSCRIPTIONS,
  TEMPLATE_SUBSCRIPTION_AUTO_CHECK_KEY,
  TEMPLATE_SUBSCRIPTIONS_KEY,
  TemplateSubscriptionError,
  cacheSubscriptionBundle,
  countSubscriptionUpdates,
  getCachedSubscriptionBundle,
  loadTemplateSubscriptionAutoCheck,
  loadTemplateSubscriptionCache,
  loadTemplateSubscriptions,
  markSubscriptionNotified,
  markSubscriptionImported,
  normalizeTemplateSubscriptionUrl,
  recordSubscriptionCheck,
  recordSubscriptionError,
  removeCachedSubscriptionBundle,
  removeTemplateSubscription,
  saveTemplateSubscriptionAutoCheck,
  saveTemplateSubscriptions,
  subscriptionChecksum,
  subscriptionIsDueForCheck,
  subscriptionNameFromUrl,
  subscriptionNeedsNotification,
  subscriptionsDueForAutoCheck,
  upsertTemplateSubscription,
} from '../src/client/template-subscriptions.ts'
import { runTemplateSubscriptionAutoCheck } from '../src/client/template-subscription-auto-check.ts'
import { SHARE_TEMPLATE_PACKS } from '../src/client/share-template-market.ts'
import { shareBundleToJson } from '../src/client/share-bundle.ts'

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

test('auto-check settings normalize, clamp, persist, and tolerate bad data', () => {
  const storage = memoryStorage()
  assert.deepEqual(loadTemplateSubscriptionAutoCheck(storage), { enabled: true, intervalHours: 6 })
  assert.equal(saveTemplateSubscriptionAutoCheck(storage, { enabled: false, intervalHours: 0 }), true)
  assert.deepEqual(loadTemplateSubscriptionAutoCheck(storage), { enabled: false, intervalHours: 1 })
  assert.equal(saveTemplateSubscriptionAutoCheck(storage, { enabled: true, intervalHours: 999 }), true)
  assert.deepEqual(loadTemplateSubscriptionAutoCheck(storage), { enabled: true, intervalHours: 168 })
  storage.setItem(TEMPLATE_SUBSCRIPTION_AUTO_CHECK_KEY, '{bad')
  assert.deepEqual(loadTemplateSubscriptionAutoCheck(storage), { enabled: true, intervalHours: 6 })
})

test('subscription due checks honor interval and auto-check switch', () => {
  const now = 1_000_000
  const base = upsertTemplateSubscription([], 'https://example.com/pack.json', now).subscription
  assert.equal(subscriptionIsDueForCheck(base, now, 6), true)
  const checked = recordSubscriptionCheck(base, 'aaa', now)
  assert.equal(subscriptionIsDueForCheck(checked, now + 6 * 60 * 60 * 1000 - 1, 6), false)
  assert.equal(subscriptionIsDueForCheck(checked, now + 6 * 60 * 60 * 1000, 6), true)
  assert.deepEqual(subscriptionsDueForAutoCheck([checked], now + 7 * 60 * 60 * 1000, { enabled: false, intervalHours: 6 }), [])
  assert.equal(subscriptionsDueForAutoCheck([checked], now + 7 * 60 * 60 * 1000, { enabled: true, intervalHours: 6 }).length, 1)
})

test('auto-check caches bundles, announces updates once, and records failures', async () => {
  const storage = memoryStorage()
  let now = 5_000_000
  const firstPack = SHARE_TEMPLATE_PACKS[0]
  const secondPack = SHARE_TEMPLATE_PACKS[1]
  assert.ok(firstPack !== undefined && secondPack !== undefined)
  const firstJson = shareBundleToJson(firstPack.bundle)
  const secondJson = shareBundleToJson(secondPack.bundle)
  assert.notEqual(firstPack.bundle.checksum, secondPack.bundle.checksum)

  assert.equal(saveTemplateSubscriptionAutoCheck(storage, { enabled: true, intervalHours: 1 }), true)
  const subscription = upsertTemplateSubscription([], 'https://example.com/pack.json', now).subscription
  saveTemplateSubscriptions(storage, [subscription])

  const notifications = []
  const calls = []
  const first = await runTemplateSubscriptionAutoCheck({
    storage,
    now: () => now,
    fetchText: async url => {
      calls.push(url)
      return firstJson
    },
    notify: update => { notifications.push(update) },
  })
  assert.equal(first.checked, 1)
  assert.equal(first.updates, 1)
  assert.equal(first.failed, 0)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0]?.checksum, firstPack.bundle.checksum)
  assert.equal(getCachedSubscriptionBundle(storage, subscription.id), firstJson)
  const [saved] = loadTemplateSubscriptions(storage)
  assert.equal(saved?.status, 'update')
  assert.equal(saved?.lastSeenChecksum, firstPack.bundle.checksum)
  assert.equal(saved?.notifiedChecksum, firstPack.bundle.checksum)
  assert.equal(countSubscriptionUpdates(loadTemplateSubscriptions(storage)), 1)
  assert.equal(subscriptionNeedsNotification(saved, firstPack.bundle.checksum), false)
  assert.equal(markSubscriptionNotified(saved, 'other').notifiedChecksum, 'other')

  const skipped = await runTemplateSubscriptionAutoCheck({
    storage,
    now: () => now,
    fetchText: async () => { throw new Error('should not fetch before the interval') },
  })
  assert.equal(skipped.checked, 0)
  assert.equal(calls.length, 1)

  now += 2 * 60 * 60 * 1000
  const second = await runTemplateSubscriptionAutoCheck({
    storage,
    now: () => now,
    fetchText: async () => secondJson,
    notify: update => { notifications.push(update) },
  })
  assert.equal(second.checked, 1)
  assert.equal(second.updates, 1)
  assert.equal(notifications.length, 2)
  assert.equal(notifications[1]?.checksum, secondPack.bundle.checksum)
  assert.equal(getCachedSubscriptionBundle(storage, subscription.id), secondJson)

  now += 2 * 60 * 60 * 1000
  const repeated = await runTemplateSubscriptionAutoCheck({
    storage,
    now: () => now,
    fetchText: async () => secondJson,
    notify: update => { notifications.push(update) },
  })
  assert.equal(repeated.checked, 1)
  assert.equal(repeated.updates, 1)
  assert.equal(notifications.length, 2)

  now += 2 * 60 * 60 * 1000
  const failed = await runTemplateSubscriptionAutoCheck({
    storage,
    now: () => now,
    fetchText: async () => { throw new Error('offline') },
  })
  assert.equal(failed.checked, 0)
  assert.equal(failed.failed, 1)
  const [errored] = loadTemplateSubscriptions(storage)
  assert.equal(errored?.status, 'error')
  assert.equal(errored?.error, 'offline')

  assert.equal(saveTemplateSubscriptionAutoCheck(storage, { enabled: false, intervalHours: 1 }), true)
  const disabled = await runTemplateSubscriptionAutoCheck({
    storage,
    now: () => now,
    fetchText: async () => { throw new Error('should not fetch while disabled') },
  })
  assert.equal(disabled.checked, 0)
  assert.equal(disabled.notifications.length, 0)
})
