import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, Trash2, X } from 'lucide-react'
import type { TrashedEntry, TrashKind } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import { tt } from './helpers.ts'
import css from './trash-dialog.module.css'

type TrashFilter = 'all' | TrashKind

export function TrashDialog({ api, onClose, onChanged }: {
  api: ImageGenApi
  onClose: () => void
  onChanged: () => void | Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [entries, setEntries] = useState<TrashedEntry[] | null>(null)
  const [filter, setFilter] = useState<TrashFilter>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => {
      if (typeof element.close === 'function') element.close()
    }
  }, [])

  useEffect(() => {
    let alive = true
    void api.trashList().then(
      list => { if (alive) setEntries(list) },
      caught => { if (alive) { setEntries([]); setError(caught instanceof Error ? caught.message : String(caught)) } },
    )
    return () => { alive = false }
  }, [api])

  const shown = (entries ?? []).filter(entry => filter === 'all' || entry.kind === filter)

  const run = async (key: string, operation: () => Promise<TrashedEntry[]>): Promise<void> => {
    if (busy !== null) return
    setBusy(key)
    setError(null)
    try {
      setEntries(await operation())
      await onChanged()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      try { setEntries(await api.trashList()) } catch { /* keep the last list */ }
    } finally {
      setBusy(null)
    }
  }

  const restore = (entry: TrashedEntry): Promise<void> =>
    run(`restore:${entry.item.id}`, async () => (await api.trashRestore(entry.kind, [entry.item.id])).entries)

  const purge = (entry: TrashedEntry): Promise<void> => {
    if (!window.confirm(tt('trash.purgeConfirm'))) return Promise.resolve()
    return run(`purge:${entry.item.id}`, () => api.trashPurge(entry.kind, [entry.item.id]))
  }

  const empty = (kind: TrashKind): Promise<void> => {
    if (!window.confirm(tt('trash.emptyConfirm'))) return Promise.resolve()
    return run(`empty:${kind}`, () => api.trashEmpty(kind))
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.content}>
        <div className={css.top}>
          <div>
            <h2 id={heading}>{tt('trash.title')}</h2>
            <p className={css.hint}>{tt('trash.hint')}</p>
          </div>
          <button type="button" className={css.close} aria-label={tt('preview.close')} onClick={onClose}><X size={20} /></button>
        </div>
        <div className={css.toolbar}>
          <div className={css.tabs} role="group" aria-label={tt('trash.filterLabel')}>
            {(['all', 'history', 'gallery'] as const).map(kind => (
              <button key={kind} type="button" data-active={filter === kind ? '' : undefined} onClick={() => { setFilter(kind) }}>
                {kind === 'all' ? tt('trash.filterAll') : kind === 'history' ? tt('trash.filterHistory') : tt('trash.filterGallery')}
              </button>
            ))}
          </div>
          <div className={css.actions}>
            <button type="button" disabled={busy !== null || !(entries ?? []).some(entry => entry.kind === 'history')}
              onClick={() => { void empty('history') }}>{tt('trash.emptyHistory')}</button>
            <button type="button" disabled={busy !== null || !(entries ?? []).some(entry => entry.kind === 'gallery')}
              onClick={() => { void empty('gallery') }}>{tt('trash.emptyGallery')}</button>
          </div>
        </div>
        {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
        {entries === null
          ? <p className={css.empty}>{tt('trash.loading')}</p>
          : shown.length === 0
            ? <p className={css.empty}>{tt('trash.empty')}</p>
            : <ul className={css.list}>
                {shown.map(entry => {
                  const image = entry.item.images[0]
                  return <li key={`${entry.kind}:${entry.item.id}`} className={css.row}>
                    {image !== undefined
                      ? <img className={css.thumb} src={image.thumbUrl ?? image.url} alt="" loading="lazy" />
                      : <span className={css.thumb} aria-hidden="true" />}
                    <div className={css.meta}>
                      <strong>{entry.item.title ?? entry.item.prompt}</strong>
                      <span>
                        {entry.kind === 'history' ? tt('trash.kindHistory') : tt('trash.kindGallery')}
                        {' · '}{tt('trash.deletedAt', { date: new Date(entry.deletedAt).toLocaleString() })}
                        {' · '}{tt('trash.imageCount', { count: entry.item.images.length })}
                      </span>
                    </div>
                    <div className={css.rowActions}>
                      <button type="button" disabled={busy !== null} onClick={() => { void restore(entry) }}>
                        <RotateCcw size={14} aria-hidden="true" /> {tt('trash.restore')}
                      </button>
                      <button type="button" data-danger disabled={busy !== null} onClick={() => { void purge(entry) }}>
                        <Trash2 size={14} aria-hidden="true" /> {tt('trash.purge')}
                      </button>
                    </div>
                  </li>
                })}
              </ul>}
      </div>
    </dialog>,
    document.body,
  )
}
