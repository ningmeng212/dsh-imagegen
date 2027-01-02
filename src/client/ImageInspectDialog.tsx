import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import type { ImageGenApi } from './api.ts'
import type { ImageInspectMode, ImageInspectResult } from '../image-inspector.ts'
import type { HistoryEntry } from '../protocol.ts'
import css from './image-inspect-dialog.module.css'

export interface ImageInspectTarget {
  dataUrl?: string
  galleryId?: string
  prompt?: string
  label?: string
}

const MODES: readonly ImageInspectMode[] = ['both', 'quality', 'ocr']

export function ImageInspectDialog({ api, target, onClose, onSaved }: {
  api: ImageGenApi
  target: ImageInspectTarget
  onClose: () => void
  onSaved?: (entries: HistoryEntry[]) => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [mode, setMode] = useState<ImageInspectMode>('both')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<ImageInspectResult | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [saveError, setSaveError] = useState('')
  const requestId = useRef(0)

  const run = async (nextMode: ImageInspectMode): Promise<void> => {
    const id = ++requestId.current
    setRunning(true)
    setError('')
    setSaveState('idle')
    setSaveError('')
    setResult(null)
    try {
      const next = await api.inspectImage({
        mode: nextMode,
        ...(target.dataUrl === undefined ? {} : { dataUrl: target.dataUrl }),
        ...(target.galleryId === undefined ? {} : { galleryId: target.galleryId }),
        ...(target.prompt === undefined || target.prompt === '' ? {} : { prompt: target.prompt }),
      })
      if (id !== requestId.current) return
      setResult(next)
    } catch (caught) {
      if (id !== requestId.current) return
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      if (id === requestId.current) setRunning(false)
    }
  }

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function' && !element.open) element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function' && element.open) element.close() }
  }, [])

  useEffect(() => {
    void run(mode)
    return () => { requestId.current += 1 }
    // Only re-run when the target or mode actually changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, target.dataUrl, target.galleryId, target.prompt])

  const copy = async (text: string, kind: string): Promise<void> => {
    if (text === '') return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
    } catch {
      setCopied('failed')
    }
    window.setTimeout(() => { setCopied('') }, 2000)
  }

  const verdictText = (verdict: ImageInspectResult['verdict']): string => {
    switch (verdict) {
      case 'pass': return tt('inspect.verdict.pass')
      case 'review': return tt('inspect.verdict.review')
      case 'fail': return tt('inspect.verdict.fail')
      default: return tt('inspect.verdict.unknown')
    }
  }

  const report = result === null ? '' : JSON.stringify(result, null, 2)

  const saveOcr = async (): Promise<void> => {
    if (result === null || target.galleryId === undefined) return
    setSaveState('saving')
    setSaveError('')
    try {
      const entries = await api.gallerySetOcr(target.galleryId, result.ocrText)
      onSaved?.(entries)
      setSaveState('saved')
    } catch (caught) {
      setSaveState('idle')
      setSaveError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading} data-inspect-dialog=""
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.form}>
        <h2 id={heading}>{tt('inspect.title')}</h2>
        <div className={css.body}>
          {target.dataUrl !== undefined ? <img className={css.thumb} src={target.dataUrl} alt={target.label ?? tt('inspect.title')} /> : null}
          <div className={css.modes} role="group" aria-label={tt('inspect.mode')}>
            {MODES.map(item => (
              <button key={item} type="button" className={css.modeButton} aria-pressed={mode === item} data-inspect-mode={item}
                disabled={running} onClick={() => { setMode(item) }}>
                {tt(item === 'both' ? 'inspect.mode.both' : item === 'quality' ? 'inspect.mode.quality' : 'inspect.mode.ocr')}
              </button>
            ))}
          </div>
        </div>
        {running ? <p className={css.state} role="status">{tt('inspect.running')}</p> : null}
        {error !== '' ? <p className={css.error} role="alert">{tt('inspect.failed', { error })}</p> : null}
        {result !== null && !running ? (
          <div className={css.result}>
            <div className={css.scoreRow}>
              {result.quality !== null ? (
                <div className={css.score}>
                  <span className={css.scoreValue} data-inspect-score="">{result.quality}</span>
                  <span className={css.scoreLabel}>{tt('inspect.quality')}</span>
                </div>
              ) : (
                <div className={css.score}>
                  <span className={css.scoreValue} data-inspect-score="">—</span>
                  <span className={css.scoreLabel}>{tt('inspect.quality')}</span>
                </div>
              )}
              <span className={`${css.verdict} ${css[`verdict_${result.verdict}`] ?? ''}`} data-inspect-verdict={result.verdict}>
                {verdictText(result.verdict)}
              </span>
            </div>
            {result.summary !== '' ? <p className={css.summary}>{result.summary}</p> : null}
            <section className={css.section}>
              <h3>{tt('inspect.issues')}</h3>
              {result.issues.length === 0 ? (
                <p className={css.muted}>{tt('inspect.noIssues')}</p>
              ) : (
                <ul className={css.issues} data-inspect-issues="">
                  {result.issues.map((issue, index) => (
                    <li key={index}>
                      {issue.severity !== undefined ? <span className={`${css.severity} ${css[`sev_${issue.severity}`] ?? ''}`}>{issue.severity}</span> : null}
                      {issue.text}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className={css.section}>
              <div className={css.sectionHead}>
                <h3>{tt('inspect.ocr')}</h3>
                <button type="button" className={css.small} data-inspect-copy-ocr="" disabled={result.ocrText === ''}
                  onClick={() => { void copy(result.ocrText, 'ocr') }}>
                  {copied === 'ocr' ? tt('inspect.copied') : tt('inspect.copyOcr')}
                </button>
                {target.galleryId !== undefined && result.ocrText.trim() !== '' ? (
                  <button type="button" className={css.small} data-inspect-save-ocr="" disabled={saveState === 'saving'}
                    onClick={() => { void saveOcr() }}>
                    {saveState === 'saved' ? tt('inspect.savedOcr') : tt('inspect.saveOcr')}
                  </button>
                ) : null}
              </div>
              {result.ocrText === '' ? (
                <p className={css.muted}>{tt('inspect.noText')}</p>
              ) : (
                <pre className={css.ocrText} data-inspect-ocr="">{result.ocrText}</pre>
              )}
              {saveError !== '' ? <p className={css.error} role="alert">{tt('inspect.failed', { error: saveError })}</p> : null}
            </section>
          </div>
        ) : null}
        <footer className={css.footer}>
          <button type="button" className={css.secondary} onClick={onClose}>{tt('inspect.close')}</button>
          <button type="button" className={css.secondary} disabled={result === null || running} data-inspect-copy-report=""
            onClick={() => { void copy(report, 'report') }}>
            {copied === 'report' ? tt('inspect.copied') : copied === 'failed' ? tt('inspect.copyFailed') : tt('inspect.copyReport')}
          </button>
          <button type="button" className={css.primary} disabled={running} data-inspect-rerun=""
            onClick={() => { void run(mode) }}>
            {tt('inspect.rerun')}
          </button>
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
