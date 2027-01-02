/**
 * Per-channel generation health: recent latency and success outcomes recorded
 * in memory by the host runtime so the settings page can show which channel
 * is slow or failing without calling any upstream. Nothing is persisted or
 * sent anywhere; a host restart starts a fresh window.
 */

export interface ChannelHealthSample {
  ok: boolean
  durationMs: number
  /** Short error message when `ok` is false. */
  error?: string
  at: number
}

export interface ChannelHealthSummary {
  channelId: string
  total: number
  success: number
  failed: number
  successRate: number | null
  avgMs: number | null
  lastMs: number | null
  lastAt: number | null
  lastOk: boolean | null
  lastError: string | null
  /** Most recent outcomes, oldest → newest (at most `CHANNEL_HEALTH_RECENT`). */
  recent: boolean[]
}

export const CHANNEL_HEALTH_WINDOW = 50
export const CHANNEL_HEALTH_RECENT = 20

function summarize(channelId: string, samples: readonly ChannelHealthSample[]): ChannelHealthSummary {
  if (samples.length === 0) {
    return {
      channelId,
      total: 0,
      success: 0,
      failed: 0,
      successRate: null,
      avgMs: null,
      lastMs: null,
      lastAt: null,
      lastOk: null,
      lastError: null,
      recent: [],
    }
  }
  const success = samples.filter(sample => sample.ok).length
  const failed = samples.length - success
  const totalMs = samples.reduce((sum, sample) => sum + sample.durationMs, 0)
  const last = samples[samples.length - 1]!
  return {
    channelId,
    total: samples.length,
    success,
    failed,
    successRate: success / samples.length,
    avgMs: Math.round(totalMs / samples.length),
    lastMs: last.durationMs,
    lastAt: last.at,
    lastOk: last.ok,
    lastError: last.ok ? null : (last.error ?? ''),
    recent: samples.slice(-CHANNEL_HEALTH_RECENT).map(sample => sample.ok),
  }
}

export class ChannelHealthStore {
  private readonly samples = new Map<string, ChannelHealthSample[]>()
  private readonly maxSamples: number

  constructor(maxSamples = CHANNEL_HEALTH_WINDOW) {
    this.maxSamples = Math.max(1, Math.floor(maxSamples))
  }

  record(channelId: string, sample: ChannelHealthSample): void {
    const key = channelId.trim() === '' ? 'default' : channelId
    const list = this.samples.get(key) ?? []
    list.push({
      ok: sample.ok === true,
      durationMs: Math.max(0, Math.round(Number.isFinite(sample.durationMs) ? sample.durationMs : 0)),
      at: Number.isFinite(sample.at) ? sample.at : Date.now(),
      ...(sample.ok === true ? {} : { error: (sample.error ?? '').slice(0, 240) }),
    })
    if (list.length > this.maxSamples) list.splice(0, list.length - this.maxSamples)
    this.samples.set(key, list)
  }

  /** Summaries for the requested channel ids first, then any stale extra ids. */
  snapshot(channelIds?: readonly string[]): ChannelHealthSummary[] {
    const requested = [...new Set((channelIds ?? []).map(id => id.trim() === '' ? 'default' : id))]
    const extras = [...this.samples.keys()].filter(id => !requested.includes(id))
    return [...requested, ...extras].map(id => summarize(id, this.samples.get(id) ?? []))
  }

  reset(channelId?: string): void {
    if (channelId === undefined) this.samples.clear()
    else this.samples.delete(channelId)
  }
}
