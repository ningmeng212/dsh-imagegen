import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import { loadRaster, canvasToDataUrl } from './image-ops.ts'
import { applyQuickEdit, QUICK_EDIT_DEFAULT, QUICK_FILTERS, rotateQuickState, type QuickEditState, type QuickEditTarget } from './quick-edit.ts'
import type { GeneratedImage } from '../protocol.ts'
import { downloadImage, saveImageToAlbum } from './result-board.ts'
import css from './quick-edit-dialog.module.css'

export function QuickEditDialog({ target, onClose, onSave }: {
  target: QuickEditTarget
  onClose: () => void
  onSave?: (image: GeneratedImage) => void | Promise<void>
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [source, setSource] = useState<HTMLCanvasElement | null>(null)
  const [state, setState] = useState<QuickEditState>(QUICK_EDIT_DEFAULT)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [showOriginal, setShowOriginal] = useState(false)
  const runId = useRef(0)

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function' && !element.open) element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function' && element.open) element.close() }
  }, [])

  useEffect(() => {
    let cancelled = false
    setSource(null)
    setPreview('')
    setError('')
    setState(QUICK_EDIT_DEFAULT)
    setShowOriginal(false)
    loadRaster(target.dataUrl, 2048).then((canvas) => {
      if (!cancelled) setSource(canvas)
    }).catch((caught) => {
      if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught))
    })
    return () => { cancelled = true }
  }, [target.dataUrl])

  useEffect(() => {
    if (source === null) return
    const id = ++runId.current
    setBusy(true)
    setError('')
    // Yield once so the pressed button feedback paints before the sync raster work.
    const timer = window.setTimeout(() => {
      try {
        const canvas = applyQuickEdit(source, state)
        if (id === runId.current) setPreview(canvasToDataUrl(canvas))
      } catch (caught) {
        if (id === runId.current) setError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        if (id === runId.current) setBusy(false)
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [source, state])

  const editedImage = (): GeneratedImage | null => {
    if (preview === '') return null
    const separator = preview.indexOf(',')
    if (separator < 0) return null
    return { b64: preview.slice(separator + 1), mime: 'image/png' }
  }

  const saveToGallery = (): void => {
    const image = editedImage()
    if (image === null || onSave === undefined) return
    setSaving(true)
    Promise.resolve(onSave(image)).then(() => { onClose() }).catch((caught) => {
      setError(caught instanceof Error ? caught.message : String(caught))
    }).finally(() => { setSaving(false) })
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.panel}>
        <header className={css.header}>
          <h2 id={heading}>{tt('quickEdit.title')}</h2>
          <button type="button" className={css.close} onClick={onClose} aria-label={tt('quickEdit.close')}>×</button>
        </header>
        <div className={css.stage} data-original={showOriginal ? '' : undefined}>
          {preview !== ''
            ? <img className={css.preview} src={showOriginal ? target.dataUrl : preview} alt="" />
            : <div className={css.loading}>{error === '' ? tt('quickEdit.loading') : ''}</div>}
          {busy && preview !== '' ? <span className={css.working}>{tt('quickEdit.working')}</span> : null}
        </div>
        {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
        <div className={css.controls}>
          <div className={css.row}>
            <button type="button" data-quick-edit-rotate="left" onClick={() => { setState(value => rotateQuickState(value, 'left')) }}>{tt('quickEdit.rotateLeft')}</button>
            <button type="button" data-quick-edit-rotate="right" onClick={() => { setState(value => rotateQuickState(value, 'right')) }}>{tt('quickEdit.rotateRight')}</button>
            <button type="button" aria-pressed={state.flipH} onClick={() => { setState(value => ({ ...value, flipH: !value.flipH })) }}>{tt('quickEdit.flipH')}</button>
            <button type="button" aria-pressed={state.flipV} onClick={() => { setState(value => ({ ...value, flipV: !value.flipV })) }}>{tt('quickEdit.flipV')}</button>
            <button type="button" data-quick-edit-compare="" aria-pressed={showOriginal} disabled={preview === ''} onClick={() => { setShowOriginal(value => !value) }}>{tt('quickEdit.compare')}</button>
          </div>
          <div className={css.filters} role="group" aria-label={tt('quickEdit.filters')}>
            {QUICK_FILTERS.map(filter => (
              <button key={filter.id} type="button" className={css.filter} data-filter={filter.id} data-active={state.filter === filter.id || undefined}
                aria-pressed={state.filter === filter.id} onClick={() => { setState(value => ({ ...value, filter: filter.id })) }}>
                {tt(filter.labelKey)}
              </button>
            ))}
          </div>
        </div>
        <footer className={css.footer}>
          <button type="button" data-quick-edit-reset="" disabled={preview === ''} onClick={() => { setState(QUICK_EDIT_DEFAULT); setShowOriginal(false) }}>{tt('quickEdit.reset')}</button>
          <span className={css.spacer} />
          <button type="button" disabled={preview === ''} onClick={() => { const image = editedImage(); if (image !== null) downloadImage(image, 'dsh-image-edit') }}>{tt('download')}</button>
          <button type="button" disabled={preview === ''} onClick={() => { const image = editedImage(); if (image !== null) void saveImageToAlbum(image, 'dsh-image-edit') }}>{tt('album.save')}</button>
          {onSave !== undefined ? (
            <button type="button" className={css.primary} data-quick-edit-save="" disabled={preview === '' || saving} onClick={saveToGallery}>{tt('quickEdit.saveGallery')}</button>
          ) : null}
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
