import type { RemoteDeviceRecord } from '../protocol.ts'

function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

/**
 * Export one row per redeemed device with the limits and counters the owner
 * sees in the invite panel. This is a client-side view over the already
 * authenticated overview response and never contains invite codes or tokens.
 */
export function inviteUsageCsv(devices: RemoteDeviceRecord[], now = Date.now()): string {
  const today = dayKey(now)
  const rows = devices.map(device => {
    const usedToday = device.usageDay === today ? device.usageCount ?? 0 : 0
    const dailyLimit = device.dailyQuota ?? 0
    const totalLimit = device.totalQuota ?? 0
    const usedTotal = device.usageTotal ?? 0
    const status = device.revokedAt !== undefined ? 'revoked'
      : device.expiresAt <= now ? 'expired'
        : device.pausedAt !== undefined ? 'paused' : 'active'
    return [
      device.name,
      device.scope,
      status,
      dailyLimit > 0 ? String(dailyLimit) : '',
      String(usedToday),
      dailyLimit > 0 ? String(Math.max(0, dailyLimit - usedToday)) : '',
      totalLimit > 0 ? String(totalLimit) : '',
      String(usedTotal),
      totalLimit > 0 ? String(Math.max(0, totalLimit - usedTotal)) : '',
      (device.sizes ?? []).join(';'),
      (device.models ?? []).join(';'),
      new Date(device.expiresAt).toISOString(),
      device.lastSeenAt === undefined ? '' : new Date(device.lastSeenAt).toISOString(),
    ].map(csvCell).join(',')
  })
  const header = ['device', 'scope', 'status', 'daily_quota', 'today_used', 'today_remaining', 'total_quota', 'total_used', 'total_remaining', 'sizes', 'models', 'expires_at', 'last_seen_at'].join(',')
  return `\uFEFF${[header, ...rows].join('\r\n')}\r\n`
}
