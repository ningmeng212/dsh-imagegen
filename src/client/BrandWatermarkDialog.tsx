import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage, tt } from './helpers.ts'
import type { GeneratedImage } from '../protocol.ts'
import {
  DEFAULT_WATERMARK_OPTIONS,
  addWatermarkToImage,
  watermarkedImage,
  WATERMARK_POSITIONS,
  type WatermarkPosition,
} from './brand-watermark.ts'
import css from './brand-watermark-dialog.module.css'

const POSITION_KEYS: Record<WatermarkPosition, Parameters<typeof tt>[0]> = {
  'top-left': 'watermark.position.topLeft',
  'top-right': 'watermark.position.topRight',
  'bottom-left': 'watermark.position.bottomLeft',
  'bottom-right': 'watermark.position.bottomRight',
  center: 'watermark.position.center',
  tile: 'watermark.position.tile',
}

export function BrandWatermarkDialog({ src, onApply, onClose }: {
  src: string
  onApply: (image: GeneratedImage) => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [text, setText] = useState('')
  const [position, setPosition] = useState<WatermarkPosition>(DEFAULT_WATERMARK_OPTIONS.position)
  const [opacity, setOpacity] = useState(DEFAULT_WATERMARK_OPTIONS.opacity)
  const [size, setSize] = useState(DEFAULT_WATERMARK_OPTIONS.size)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const close = (): void => { if (!busy) onClose() }
  const canApply = text.trim() !== '' && !busy
  const apply = async (): Promise<void> => {
    if (!canApply) return
    setBusy(true)
    setError('')
    try {
      const result = await addWatermarkToImage(src, { text, position, opacity, size })
      onApply(watermarkedImage(result.image, result.width, result.height))
      onClose()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); close() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <form className={css.form} onSubmit={event => { event.preventDefault(); void apply() }}>
        <h2 id={heading}>{tt('watermark.title')}</h2>
        <p className={css.hint}>{tt('watermark.hint')}</p>
        <img className={css.preview} src={src} alt="" />
        <fieldset disabled={busy}>
          <label className={css.field}>
            <span>{tt('watermark.text')}</span>
            <input className={css.input} value={text} maxLength={80} placeholder={tt('watermark.placeholder')}
              onChange={event => { setText(event.target.value) }} />
          </label>
          <label className={css.field}>
            <span>{tt('watermark.position')}</span>
            <select className={css.input} value={position} onChange={event => { setPosition(event.target.value as WatermarkPosition) }}>
              {WATERMARK_POSITIONS.map(item => <option key={item} value={item}>{tt(POSITION_KEYS[item])}</option>)}
            </select>
          </label>
          <label className={css.field}>
            <span>{tt('watermark.opacity')} · {Math.round(opacity * 100)}%</span>
            <input type="range" min="0.1" max="1" step="0.05" value={opacity}
              onChange={event => { setOpacity(Number(event.target.value)) }} />
          </label>
          <label className={css.field}>
            <span>{tt('watermark.size')} · {Math.round(size * 100)}%</span>
            <input type="range" min="0.02" max="0.12" step="0.005" value={size}
              onChange={event => { setSize(Number(event.target.value)) }} />
          </label>
        </fieldset>
        <p className={css.local}>{tt('watermark.local')}</p>
        {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>{tt('mask.cancel')}</button>
          <button type="submit" className={css.primary} disabled={!canApply}>
            {busy ? tt('watermark.applying') : tt('watermark.apply')}
          </button>
        </footer>
      </form>
    </dialog>,
    document.body,
  )
}
