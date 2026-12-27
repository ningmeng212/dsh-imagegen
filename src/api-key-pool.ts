/**
 * Per-channel API key pool for multi-key settings.
 *
 * A channel's secret may hold several keys separated by commas, semicolons or
 * whitespace. Each generation rotates through the available keys; a key that
 * hits a rate limit / quota / auth error rests for a cooldown so the next
 * request uses a healthy one instead of retrying the same exhausted key.
 * Cooldowns live in memory only: a host restart forgets them, which is fine
 * because a fresh process has no fresh knowledge about the upstream's quota.
 */

/** Key statuses that mean "this key should rest": rate limit, quota, auth. */
export function keyCooldownMs(status: number | undefined): number | undefined {
  switch (status) {
    case 429: return 60_000
    case 402: return 120_000
    case 401:
    case 403: return 300_000
    default: return undefined
  }
}

/** Split a channel secret into distinct keys; a single key stays untouched. */
export function parseApiKeys(secret: string): string[] {
  const keys = secret
    .split(/[\s,，;；]+/u)
    .map(key => key.trim())
    .filter(key => key !== '')
  return [...new Set(keys)]
}

/** Round-robin key selection plus in-memory cooldowns, keyed by channel. */
export class ApiKeyPool {
  private cursors = new Map<string, number>()
  private cooldowns = new Map<string, number>()

  /** Keys in attempt order: healthy ones first (rotated), cooling ones last. */
  order(channelId: string, secret: string, now = Date.now()): string[] {
    const keys = parseApiKeys(secret)
    if (keys.length <= 1) return keys
    const cursor = (this.cursors.get(channelId) ?? 0) % keys.length
    this.cursors.set(channelId, (cursor + 1) % keys.length)
    const rotated = [...keys.slice(cursor), ...keys.slice(0, cursor)]
    const healthy = rotated.filter(key => (this.cooldowns.get(this.id(channelId, key)) ?? 0) <= now)
    const cooling = rotated
      .filter(key => !healthy.includes(key))
      .sort((a, b) => (this.cooldowns.get(this.id(channelId, a)) ?? 0) - (this.cooldowns.get(this.id(channelId, b)) ?? 0))
    return [...healthy, ...cooling]
  }

  /** Put a key into cooldown when its error is credential/rate-limit related. */
  reportFailure(channelId: string, key: string, status: number | undefined, now = Date.now()): number | undefined {
    const cooldown = keyCooldownMs(status)
    if (cooldown !== undefined) this.cooldowns.set(this.id(channelId, key), now + cooldown)
    return cooldown
  }

  /** Remaining cooldown for one key, in milliseconds (0 means healthy). */
  cooldownRemaining(channelId: string, key: string, now = Date.now()): number {
    return Math.max(0, (this.cooldowns.get(this.id(channelId, key)) ?? 0) - now)
  }

  /** Clear all rotation/cooldown state (tests and profile reloads). */
  reset(): void {
    this.cursors.clear()
    this.cooldowns.clear()
  }

  private id(channelId: string, key: string): string {
    return `${channelId}\u0000${key}`
  }
}
