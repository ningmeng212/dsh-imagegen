/**
 * Browser-local subscriptions for remote share bundles. The module is pure
 * about storage and state transitions so the dialog and unit tests share the
 * exact update semantics; network fetching stays in the dialog via the
 * existing `fetchShareBundleFromUrl` guard.
 */
import { ShareBundleError, parseShareBundleUrl } from './share-bundle.ts'

export const TEMPLATE_SUBSCRIPTIONS_KEY = 'dsh-imagegen.template-subscriptions.v1'
export const TEMPLATE_SUBSCRIPTION_CACHE_KEY = 'dsh-imagegen.template-subscription-cache.v1'
export const TEMPLATE_SUBSCRIPTION_AUTO_CHECK_KEY = 'dsh-imagegen.template-subscription-auto-check.v1'
export const MAX_TEMPLATE_SUBSCRIPTIONS = 20
export const DEFAULT_TEMPLATE_SUBSCRIPTION_AUTO_CHECK_HOURS = 6
export const MIN_TEMPLATE_SUBSCRIPTION_AUTO_CHECK_HOURS = 1
export const MAX_TEMPLATE_SUBSCRIPTION_AUTO_CHECK_HOURS = 168
export const TEMPLATE_SUBSCRIPTIONS_EVENT = 'dsh-imagegen:template-subscriptions'

export type TemplateSubscriptionStatus = 'never' | 'latest' | 'update' | 'error'

export interface TemplateSubscriptionAutoCheck {
  enabled: boolean
  intervalHours: number
}

export interface TemplateSubscription {
  /** Normalized URL, stable across sessions. */
  id: string
  url: string
  name: string
  addedAt: number
  lastCheckedAt?: number
  lastImportedAt?: number
  lastSeenChecksum?: string
  importedChecksum?: string
  /** Checksum already announced to the user, so a background check notifies once. */
  notifiedChecksum?: string
  status: TemplateSubscriptionStatus
  error?: string
}

export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export class TemplateSubscriptionError extends Error {
  readonly code: 'limit'
  constructor(code: 'limit', message: string) {
    super(message)
    this.name = 'TemplateSubscriptionError'
    this.code = code
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function statusOf(value: unknown): TemplateSubscriptionStatus {
  return value === 'latest' || value === 'update' || value === 'error' ? value : 'never'
}

export function normalizeTemplateSubscriptionAutoCheck(value: unknown): TemplateSubscriptionAutoCheck {
  const record = value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
  const rawHours = finite(record.intervalHours) ?? DEFAULT_TEMPLATE_SUBSCRIPTION_AUTO_CHECK_HOURS
  const intervalHours = Math.min(
    MAX_TEMPLATE_SUBSCRIPTION_AUTO_CHECK_HOURS,
    Math.max(MIN_TEMPLATE_SUBSCRIPTION_AUTO_CHECK_HOURS, Math.round(rawHours)),
  )
  return {
    enabled: typeof record.enabled === 'boolean' ? record.enabled : true,
    intervalHours,
  }
}

export function loadTemplateSubscriptionAutoCheck(storage: KeyValueStorage): TemplateSubscriptionAutoCheck {
  try {
    return normalizeTemplateSubscriptionAutoCheck(JSON.parse(storage.getItem(TEMPLATE_SUBSCRIPTION_AUTO_CHECK_KEY) ?? '{}'))
  } catch {
    return normalizeTemplateSubscriptionAutoCheck(undefined)
  }
}

export function saveTemplateSubscriptionAutoCheck(
  storage: KeyValueStorage,
  settings: TemplateSubscriptionAutoCheck,
): boolean {
  try {
    storage.setItem(TEMPLATE_SUBSCRIPTION_AUTO_CHECK_KEY, JSON.stringify(normalizeTemplateSubscriptionAutoCheck(settings)))
    return true
  } catch {
    return false
  }
}

/** Broadcast a storage change so the studio badge and open dialog stay in sync. */
export function dispatchTemplateSubscriptionsChanged(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try {
    window.dispatchEvent(new Event(TEMPLATE_SUBSCRIPTIONS_EVENT))
  } catch {
    // Runtime without DOM events: the next focus/check will refresh state.
  }
}

/** Human-readable default name derived from the URL path. */
export function subscriptionNameFromUrl(url: string): string {
  try {
    const parsed = new URL(parseShareBundleUrl(url))
    const last = parsed.pathname.split('/').filter(part => part !== '').at(-1) ?? ''
    const decoded = decodeURIComponent(last).replace(/\.json$/i, '').trim()
    return decoded === '' ? parsed.hostname : decoded
  } catch {
    return url.trim()
  }
}

export function normalizeTemplateSubscriptionUrl(url: string): string {
  const parsed = new URL(parseShareBundleUrl(url))
  parsed.hash = ''
  return parsed.href
}

export function loadTemplateSubscriptions(storage: KeyValueStorage): TemplateSubscription[] {
  let raw: unknown
  try {
    raw = JSON.parse(storage.getItem(TEMPLATE_SUBSCRIPTIONS_KEY) ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const result: TemplateSubscription[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const rawUrl = text(record.url)
    if (rawUrl === undefined) continue
    let id: string
    try {
      id = normalizeTemplateSubscriptionUrl(rawUrl)
    } catch {
      continue
    }
    if (seen.has(id)) continue
    seen.add(id)
    const subscription: TemplateSubscription = {
      id,
      url: id,
      name: text(record.name) ?? subscriptionNameFromUrl(id),
      addedAt: finite(record.addedAt) ?? 0,
      status: statusOf(record.status),
    }
    const lastCheckedAt = finite(record.lastCheckedAt)
    const lastImportedAt = finite(record.lastImportedAt)
    const lastSeenChecksum = text(record.lastSeenChecksum)
    const importedChecksum = text(record.importedChecksum)
    const notifiedChecksum = text(record.notifiedChecksum)
    const error = text(record.error)
    if (lastCheckedAt !== undefined) subscription.lastCheckedAt = lastCheckedAt
    if (lastImportedAt !== undefined) subscription.lastImportedAt = lastImportedAt
    if (lastSeenChecksum !== undefined) subscription.lastSeenChecksum = lastSeenChecksum
    if (importedChecksum !== undefined) subscription.importedChecksum = importedChecksum
    if (notifiedChecksum !== undefined) subscription.notifiedChecksum = notifiedChecksum
    if (error !== undefined) subscription.error = error
    result.push(subscription)
    if (result.length >= MAX_TEMPLATE_SUBSCRIPTIONS) break
  }
  return result
}

export function saveTemplateSubscriptions(storage: KeyValueStorage, subscriptions: readonly TemplateSubscription[]): boolean {
  try {
    storage.setItem(TEMPLATE_SUBSCRIPTIONS_KEY, JSON.stringify(subscriptions.slice(0, MAX_TEMPLATE_SUBSCRIPTIONS)))
    return true
  } catch {
    return false
  }
}

export function loadTemplateSubscriptionCache(storage: KeyValueStorage): Record<string, string> {
  let raw: unknown
  try {
    raw = JSON.parse(storage.getItem(TEMPLATE_SUBSCRIPTION_CACHE_KEY) ?? '{}')
  } catch {
    return {}
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
}

export function saveTemplateSubscriptionCache(storage: KeyValueStorage, cache: Record<string, string>): boolean {
  try {
    storage.setItem(TEMPLATE_SUBSCRIPTION_CACHE_KEY, JSON.stringify(cache))
    return true
  } catch {
    return false
  }
}

export function cacheSubscriptionBundle(storage: KeyValueStorage, id: string, bundleText: string): boolean {
  const cache = loadTemplateSubscriptionCache(storage)
  cache[id] = bundleText
  return saveTemplateSubscriptionCache(storage, cache)
}

export function getCachedSubscriptionBundle(storage: KeyValueStorage, id: string): string | undefined {
  return loadTemplateSubscriptionCache(storage)[id]
}

export function removeCachedSubscriptionBundle(storage: KeyValueStorage, id: string): void {
  const cache = loadTemplateSubscriptionCache(storage)
  if (!(id in cache)) return
  delete cache[id]
  saveTemplateSubscriptionCache(storage, cache)
}

export function upsertTemplateSubscription(
  subscriptions: readonly TemplateSubscription[],
  url: string,
  now = Date.now(),
): { subscriptions: TemplateSubscription[]; subscription: TemplateSubscription; created: boolean } {
  let id: string
  try {
    id = normalizeTemplateSubscriptionUrl(url)
  } catch (caught) {
    if (caught instanceof ShareBundleError) throw caught
    throw new ShareBundleError('url-invalid', 'share bundle URL is invalid')
  }
  const existing = subscriptions.find(item => item.id === id)
  if (existing !== undefined) {
    return { subscriptions: [...subscriptions], subscription: existing, created: false }
  }
  if (subscriptions.length >= MAX_TEMPLATE_SUBSCRIPTIONS) {
    throw new TemplateSubscriptionError('limit', `at most ${MAX_TEMPLATE_SUBSCRIPTIONS} template subscriptions are allowed`)
  }
  const subscription: TemplateSubscription = {
    id,
    url: id,
    name: subscriptionNameFromUrl(id),
    addedAt: now,
    status: 'never',
  }
  return { subscriptions: [...subscriptions, subscription], subscription, created: true }
}

export function removeTemplateSubscription(
  subscriptions: readonly TemplateSubscription[],
  id: string,
): TemplateSubscription[] {
  return subscriptions.filter(item => item.id !== id)
}

export function recordSubscriptionCheck(
  subscription: TemplateSubscription,
  checksum: string,
  now = Date.now(),
): TemplateSubscription {
  const upToDate = subscription.importedChecksum === checksum
  return {
    ...subscription,
    lastCheckedAt: now,
    lastSeenChecksum: checksum,
    status: upToDate ? 'latest' : 'update',
    error: undefined,
  }
}

export function recordSubscriptionError(
  subscription: TemplateSubscription,
  message: string,
  now = Date.now(),
): TemplateSubscription {
  return { ...subscription, status: 'error', error: message, lastCheckedAt: now }
}

export function markSubscriptionImported(
  subscription: TemplateSubscription,
  checksum: string,
  now = Date.now(),
): TemplateSubscription {
  return {
    ...subscription,
    lastCheckedAt: now,
    lastImportedAt: now,
    lastSeenChecksum: checksum,
    importedChecksum: checksum,
    notifiedChecksum: undefined,
    status: 'latest',
    error: undefined,
  }
}

export function subscriptionChecksum(subscription: TemplateSubscription): string | undefined {
  return subscription.lastSeenChecksum ?? subscription.importedChecksum
}

/** True when a background check may announce this update checksum to the user. */
export function subscriptionNeedsNotification(subscription: TemplateSubscription, checksum: string): boolean {
  return subscription.status === 'update' && subscription.notifiedChecksum !== checksum
}

export function markSubscriptionNotified(subscription: TemplateSubscription, checksum: string): TemplateSubscription {
  return { ...subscription, notifiedChecksum: checksum }
}

export function subscriptionHasUpdate(subscription: TemplateSubscription): boolean {
  return subscription.status === 'update'
}

export function countSubscriptionUpdates(subscriptions: readonly TemplateSubscription[]): number {
  return subscriptions.filter(subscriptionHasUpdate).length
}

/** A never-checked subscription is immediately due; checked ones become due after the interval. */
export function subscriptionIsDueForCheck(
  subscription: TemplateSubscription,
  now: number,
  intervalHours: number,
): boolean {
  const intervalMs = Math.max(1, intervalHours) * 60 * 60 * 1000
  return subscription.lastCheckedAt === undefined || now - subscription.lastCheckedAt >= intervalMs
}

export function subscriptionsDueForAutoCheck(
  subscriptions: readonly TemplateSubscription[],
  now: number,
  settings: TemplateSubscriptionAutoCheck,
): TemplateSubscription[] {
  if (!settings.enabled) return []
  return subscriptions.filter(subscription => subscriptionIsDueForCheck(subscription, now, settings.intervalHours))
}
