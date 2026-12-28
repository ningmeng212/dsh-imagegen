import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage, tt } from './helpers.ts'
import { loadRaster } from './image-ops.ts'
import { OUTPAINT_RATIOS, outpaintPlan, type OutpaintRatio } from './outpaint.ts'
import css from './outpaint-dialog.module.css'

export function OutpaintDialog({ src, busy, error: externalError = '', onApply, onClose }: {
  src: string
  busy: boolean
  error?: string
  onApply: (ratio: OutpaintRatio) => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [ratio, setRatio] = useState<OutpaintRatio>('1:1')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const error = loadError !== '' ? loadError : externalError

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError('')
    void loadRaster(src, 0).then(canvas => {
      if (cancelled) return
      const next = { width: canvas.width, height: canvas.height }
      setSize(next)
      const first = OUTPAINT_RATIOS.find(item => outpaintPlan(next.width, next.height, item)?.expanded === true) ?? OUTPAINT_RATIOS[0]
      setRatio(first)
    }).catch(caught => { if (!cancelled) setLoadError(errorMessage(caught)) }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [src])

  const plan = size === null ? undefined : outpaintPlan(size.width, size.height, ratio)
  const canApply = !busy && !loading && plan?.expanded === true
  const close = (): void => { if (!busy) onClose() }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); close() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <form className={css.form} onSubmit={event => { event.preventDefault(); if (canApply) onApply(ratio) }}>
        <h2 id={heading}>{tt('outpaint.title')}</h2>
        <p className={css.hint}>{tt('outpaint.hint')}</p>
        <img className={css.preview} src={src} alt="" />
        <fieldset disabled={busy || loading}>
          <legend>{tt('outpaint.ratio')}</legend>
          <div className={css.grid}>
            {OUTPAINT_RATIOS.map(item => {
              const itemPlan = size === null ? undefined : outpaintPlan(size.width, size.height, item)
              const unavailable = itemPlan?.expanded !== true
              return (
                <button key={item} type="button" className={css.ratio} data-active={item === ratio || undefined}
                  disabled={unavailable} onClick={() => { setRatio(item) }}>
                  <span>{item}</span>
                  {itemPlan?.expanded === true ? <small>{itemPlan.width}×{itemPlan.height}</small> : null}
                </button>
              )
            })}
          </div>
        </fieldset>
        {plan?.expanded === true ? <p className={css.hint}>{tt('outpaint.maskHint')}</p> : null}
        {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>{tt('mask.cancel')}</button>
          <button type="submit" className={css.primary} disabled={!canApply}>
            {busy ? tt('outpaint.loading') : tt('outpaint.apply')}
          </button>
        </footer>
      </form>
    </dialog>,
    document.body,
  )
}
