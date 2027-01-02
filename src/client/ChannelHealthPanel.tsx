import { useCallback, useEffect, useState } from 'react'
import type { ImageGenApi } from './api.ts'
import type { ChannelHealthSummary } from '../channel-health.ts'
import { errorMessage, tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './channel-health-panel.module.css'

function formatMs(ms: number | null): string {
  if (ms === null) return '—'
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`
}

function formatTime(at: number | null): string {
  if (at === null) return ''
  try { return new Date(at).toLocaleTimeString() } catch { return '' }
}

/** Recent per-channel success/latency stats (in-memory host counters). */
export function ChannelHealthPanel({ api, channels }: {
  api: ImageGenApi
  channels: ReadonlyArray<{ id: string; name: string }>
}) {
  useImageGenLanguageTick()
  const [rows, setRows] = useState<ChannelHealthSummary[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      setRows(await api.channelHealth())
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setLoading(false)
    }
  }, [api])

  useEffect(() => { void refresh() }, [refresh])

  const nameOf = (id: string): string => {
    if (id === 'default') return channels[0]?.name ?? tt('channelHealth.unknown')
    return channels.find(channel => channel.id === id)?.name ?? id
  }
  const visible = (rows ?? []).filter(row => row.total > 0 || channels.some(channel => channel.id === row.channelId))
  const hasAny = visible.some(row => row.total > 0)

  return (
    <section className={css.panel} data-channel-health="">
      <header className={css.header}>
        <div className={css.heading}>
          <strong>{tt('channelHealth.title')}</strong>
          <small>{tt('channelHealth.hint')}</small>
        </div>
        <button type="button" className={css.refresh} disabled={loading} onClick={() => { void refresh() }}>
          {loading ? tt('channelHealth.loading') : tt('channelHealth.refresh')}
        </button>
      </header>
      {error !== null ? <p className={css.error} role="alert">{tt('channelHealth.failed', { error })}</p> : null}
      {rows === null ? (
        <p className={css.empty}>{loading ? tt('channelHealth.loading') : tt('channelHealth.empty')}</p>
      ) : !hasAny ? (
        <p className={css.empty}>{tt('channelHealth.empty')}</p>
      ) : (
        <ul className={css.list}>
          {visible.map(row => (
            <li key={row.channelId} className={css.row} data-ok={row.lastOk === null ? undefined : row.lastOk ? 'true' : 'false'}>
              <div className={css.top}>
                <span className={css.name}>
                  <i className={css.dot} data-ok={row.lastOk === null ? undefined : row.lastOk ? 'true' : 'false'} aria-hidden="true" />
                  {nameOf(row.channelId)}
                </span>
                <span className={css.badge}>{row.successRate === null ? '—' : `${Math.round(row.successRate * 100)}%`}</span>
              </div>
              {row.total > 0 ? (
                <div className={css.stats}>
                  <span>{tt('channelHealth.avg')} {formatMs(row.avgMs)}</span>
                  <span>{tt('channelHealth.total', { count: row.total })}</span>
                  {row.lastAt !== null ? <span>{formatTime(row.lastAt)}</span> : null}
                </div>
              ) : null}
              {row.recent.length > 0 ? (
                <div className={css.dots} aria-hidden="true">
                  {row.recent.map((ok, index) => <i key={index} data-ok={ok ? 'true' : 'false'} />)}
                </div>
              ) : null}
              {row.lastError !== null && row.lastError !== '' ? (
                <p className={css.lastError} title={row.lastError}>{tt('channelHealth.lastError')}: {row.lastError}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
