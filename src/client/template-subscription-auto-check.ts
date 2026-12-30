/**
 * Background checks for subscribed template bundles. Network and parsing stay
 * behind injectable functions so the studio can use the browser fetch guard
 * while tests exercise the exact same state transitions offline.
 */
import {
  SHARE_BUNDLE_URL_MAX_CHARS,
  fetchShareBundleFromUrl,
  parseShareBundle,
} from './share-bundle.ts'
import {
  cacheSubscriptionBundle,
  dispatchTemplateSubscriptionsChanged,
  loadTemplateSubscriptionAutoCheck,
  loadTemplateSubscriptions,
  markSubscriptionNotified,
  recordSubscriptionCheck,
  recordSubscriptionError,
  saveTemplateSubscriptions,
  subscriptionNeedsNotification,
  subscriptionsDueForAutoCheck,
  type KeyValueStorage,
  type TemplateSubscription,
  type TemplateSubscriptionAutoCheck,
} from './template-subscriptions.ts'

export interface TemplateSubscriptionUpdate {
  subscription: TemplateSubscription
  checksum: string
}

export interface TemplateSubscriptionAutoCheckResult {
  settings: TemplateSubscriptionAutoCheck
  subscriptions: TemplateSubscription[]
  checked: number
  updates: number
  failed: number
  notifications: TemplateSubscriptionUpdate[]
}

export interface TemplateSubscriptionAutoCheckOptions {
  storage: KeyValueStorage
  now?: () => number
  fetchText?: (url: string) => Promise<string>
  notify?: (update: TemplateSubscriptionUpdate) => void
}

function checkError(caught: unknown): string {
  return caught instanceof Error && caught.message.trim() !== '' ? caught.message : 'template subscription check failed'
}

export async function runTemplateSubscriptionAutoCheck(
  options: TemplateSubscriptionAutoCheckOptions,
): Promise<TemplateSubscriptionAutoCheckResult> {
  const now = options.now ?? Date.now
  const settings = loadTemplateSubscriptionAutoCheck(options.storage)
  const subscriptions = loadTemplateSubscriptions(options.storage)
  const result: TemplateSubscriptionAutoCheckResult = {
    settings,
    subscriptions,
    checked: 0,
    updates: 0,
    failed: 0,
    notifications: [],
  }
  if (!settings.enabled || subscriptions.length === 0) return result

  const fetchText = options.fetchText
    ?? (url => fetchShareBundleFromUrl(url, { maxChars: SHARE_BUNDLE_URL_MAX_CHARS }))
  const due = subscriptionsDueForAutoCheck(subscriptions, now(), settings)
  let current = subscriptions
  for (const subscription of due) {
    const latest = current.find(item => item.id === subscription.id) ?? subscription
    try {
      const text = await fetchText(latest.url)
      const parsed = parseShareBundle(text)
      cacheSubscriptionBundle(options.storage, latest.id, text)
      const checked = recordSubscriptionCheck(latest, parsed.bundle.checksum, now())
      result.checked += 1
      if (checked.status === 'update') {
        result.updates += 1
        if (subscriptionNeedsNotification(checked, parsed.bundle.checksum)) {
          const notified = markSubscriptionNotified(checked, parsed.bundle.checksum)
          current = current.map(item => item.id === notified.id ? notified : item)
          const update = { subscription: notified, checksum: parsed.bundle.checksum }
          result.notifications.push(update)
          options.notify?.(update)
        } else {
          current = current.map(item => item.id === checked.id ? checked : item)
        }
      } else {
        current = current.map(item => item.id === checked.id ? checked : item)
      }
    } catch (caught) {
      const failed = recordSubscriptionError(latest, checkError(caught), now())
      current = current.map(item => item.id === failed.id ? failed : item)
      result.failed += 1
    }
    saveTemplateSubscriptions(options.storage, current)
  }
  result.subscriptions = current
  if (due.length > 0) dispatchTemplateSubscriptionsChanged()
  return result
}
