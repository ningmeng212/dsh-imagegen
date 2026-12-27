import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pause, Play, Trash2, X } from 'lucide-react'
import type { GenerationTask } from '../protocol.ts'
import { errorMessage, tt } from './helpers.ts'
import css from './queue-dialog.module.css'

interface QueueDialogProps {
  open: boolean
  onClose: () => void
  tasks: GenerationTask[]
  paused: boolean
  concurrency: number
  onPause: () => Promise<void>
  onResume: () => Promise<void>
  onClear: () => Promise<void>
  onPromote: (id: string) => Promise<void>
  onCancel: (id: string) => Promise<void>
  onRetry: (id: string) => Promise<void>
}

export function QueueDialog(props: QueueDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [acting, setActing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { open } = props

  useEffect(() => {
    const element = dialog.current
    if (!open || element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [open])

  if (!open) return null

  const run = (key: string, action: () => Promise<void>): void => {
    if (acting !== null) return
    setActing(key)
    setError(null)
    void action().catch(caught => { setError(errorMessage(caught)) }).finally(() => { setActing(null) })
  }

  const active = props.tasks.filter(task => task.status === 'queued' || task.status === 'running')
  const ordered = [...active, ...props.tasks.filter(task => task.status !== 'queued' && task.status !== 'running')]
  const terminalCount = props.tasks.length - active.length

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={event => { event.preventDefault(); props.onClose() }}
      onClick={event => { if (event.target === event.currentTarget) props.onClose() }}>
      <div className={css.content}>
        <div className={css.top}>
          <div>
            <h2 id={heading}>{tt('tasks.queueTitle')}</h2>
            <p className={css.hint}>{tt('tasks.queueHint', { active: active.length, concurrency: props.concurrency })}</p>
          </div>
          <button type="button" className={css.close} aria-label={tt('preview.close')} onClick={props.onClose}><X size={20} /></button>
        </div>
        <div className={css.controls}>
          <button type="button" className={css.control} disabled={acting !== null}
            onClick={() => { run('pause', props.paused ? props.onResume : props.onPause) }}>
            {props.paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
            {props.paused ? tt('tasks.resume') : tt('tasks.pause')}
          </button>
          <button type="button" className={css.control} disabled={acting !== null || terminalCount === 0}
            onClick={() => { run('clear', props.onClear) }}>
            <Trash2 size={15} aria-hidden="true" />{tt('tasks.clearFinished')}
          </button>
          <span className={css.state} data-paused={props.paused ? 'true' : 'false'}>
            {props.paused ? tt('tasks.queuePaused') : tt('tasks.queueActive')}
          </span>
        </div>
        {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
        <div className={css.list}>
          {ordered.length === 0 ? <p className={css.empty}>{tt('tasks.empty')}</p> : ordered.map(task => (
            <article key={task.id} className={css.row} data-status={task.status}>
              <div className={css.rowTop}>
                <span className={css.status}>{tt(`tasks.${task.status}` as never)}</span>
                <span className={css.model}>{task.request.model}</span>
                <time className={css.time}>{new Date(task.createdAt).toLocaleTimeString()}</time>
              </div>
              <p className={css.prompt}>{task.request.prompt}</p>
              {task.error !== undefined && task.error !== '' ? <p className={css.taskError}>{task.error}</p> : null}
              <div className={css.rowActions}>
                {task.status === 'queued' ? (
                  <button type="button" disabled={acting !== null} onClick={() => { run(`promote:${task.id}`, () => props.onPromote(task.id)) }}>{tt('tasks.promote')}</button>
                ) : null}
                {task.status === 'queued' || task.status === 'running' ? (
                  <button type="button" disabled={acting !== null} onClick={() => { run(`cancel:${task.id}`, () => props.onCancel(task.id)) }}>{tt('tasks.cancel')}</button>
                ) : null}
                {task.status === 'failed' || task.status === 'cancelled' ? (
                  <button type="button" disabled={acting !== null} onClick={() => { run(`retry:${task.id}`, () => props.onRetry(task.id)) }}>{tt('tasks.retry')}</button>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
