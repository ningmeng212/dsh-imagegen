import { useEffect, useMemo, useState } from 'react'
import { Download, RefreshCw, ScrollText, Trash2 } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import type { AuditActor, AuditEvent } from '../protocol.ts'
import type { ImageGenKey } from './locales.ts'
import { tt, errorMessage } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import { downloadBlob } from './result-board.ts'
import css from './storage-usage.module.css'

const ACTOR_KEYS: Record<AuditActor, string> = {
  local: 'audit.source.local',
  remote: 'audit.source.remote',
  gateway: 'audit.source.gateway',
  guest: 'audit.source.guest',
  agent: 'audit.source.agent',
}

/** Owner-facing audit log view with filters, JSON export and clear. */
export function AuditLogPanel(props: { api: ImageGenApi }) {
  useImageGenLanguageTick()
  const [events, setEvents] = useState<AuditEvent[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionFilter, setActionFilter] = useState('all')
  const [actorFilter, setActorFilter] = useState<'all' | AuditActor>('all')

  const load = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      setEvents(await props.api.auditList())
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.api])

  const actions = useMemo(() => {
    const seen = new Set<string>()
    for (const event of events ?? []) seen.add(event.action)
    return [...seen].sort()
  }, [events])

  const filtered = useMemo(() => {
    return (events ?? []).filter(event =>
      (actionFilter === 'all' || event.action === actionFilter) &&
      (actorFilter === 'all' || event.actor === actorFilter))
  }, [events, actionFilter, actorFilter])

  const exportJson = (): void => {
    const blob = new Blob([JSON.stringify(events ?? [], null, 2)], { type: 'application/json; charset=utf-8' })
    downloadBlob(blob, 'dsh-imagegen-audit.json')
  }

  const clear = async (): Promise<void> => {
    if (clearing) return
    if (!window.confirm(tt('audit.clearConfirm'))) return
    setClearing(true)
    setError(null)
    try {
      await props.api.auditClear()
      setEvents(await props.api.auditList())
    } catch (caught) {
      setError(tt('audit.clearFailed', { error: errorMessage(caught) }))
    } finally {
      setClearing(false)
    }
  }

  return (
    <div className={css.panel} data-audit-log="">
      <div className={css.head}>
        <div>
          <div className={css.title}><ScrollText size={15} aria-hidden="true" />{tt('audit.title')}</div>
          <p className={css.hint}>{tt('audit.hint')}</p>
        </div>
        <div className={css.headActions}>
          <button
            type="button"
            className={css.button}
            disabled={loading}
            onClick={() => { void load() }}
            title={tt('audit.refresh')}
            aria-label={tt('audit.refresh')}
          >
            <RefreshCw size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={css.button}
            disabled={events === null}
            onClick={exportJson}
            title={tt('audit.export')}
            aria-label={tt('audit.export')}
          >
            <Download size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={css.button}
            disabled={clearing || events === null || events.length === 0}
            onClick={() => { void clear() }}
            title={tt('audit.clear')}
            aria-label={tt('audit.clear')}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className={css.filters} data-audit-filters="">
        <label className={css.filterLabel}>
          <span>{tt('audit.filterAction')}</span>
          <select
            className={css.select}
            value={actionFilter}
            onChange={(event) => { setActionFilter(event.target.value) }}
            aria-label={tt('audit.filterAction')}
          >
            <option value="all">{tt('audit.allActions')}</option>
            {actions.map(action => <option key={action} value={action}>{action}</option>)}
          </select>
        </label>
        <label className={css.filterLabel}>
          <span>{tt('audit.filterActor')}</span>
          <select
            className={css.select}
            value={actorFilter}
            onChange={(event) => { setActorFilter(event.target.value as 'all' | AuditActor) }}
            aria-label={tt('audit.filterActor')}
          >
            <option value="all">{tt('audit.allActors')}</option>
            {(Object.keys(ACTOR_KEYS) as AuditActor[]).map(actor => (
              <option key={actor} value={actor}>{tt(ACTOR_KEYS[actor] as ImageGenKey)}</option>
            ))}
          </select>
        </label>
      </div>
      {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
      {events === null && loading ? <p className={css.empty}>{tt('audit.loading')}</p> : null}
      {events !== null && events.length === 0 ? <p className={css.empty}>{tt('audit.empty')}</p> : null}
      {events !== null && events.length > 0 ? (
        <>
          <p className={css.total}>{tt('audit.count', { count: filtered.length })}</p>
          <ul className={css.list}>
            {filtered.map(event => (
              <li key={event.id} className={css.row} data-audit-row={event.id}>
                <span className={css.value}>{new Date(event.at).toLocaleString()}</span>
                <span className={css.label} style={{ fontWeight: 600 }}>{event.action}</span>
                <span className={css.value}>{tt(ACTOR_KEYS[event.actor] as ImageGenKey)}</span>
                {event.detail !== undefined ? <span className={css.path} title={event.detail}>{event.detail}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}
