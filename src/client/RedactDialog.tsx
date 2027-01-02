import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import { loadRaster, canvasToDataUrl } from './image-ops.ts'
import { applyRedaction, normalizeRedactRect, REDACT_STYLES, type RedactRegion, type RedactStyle } from './redact-edit.ts'
import type { QuickEditTarget } from './quick-edit.ts'
import type { ImageGenApi } from './api.ts'
import type { GeneratedImage } from '../protocol.ts'
import { downloadImage, saveImageToAlbum } from './result-board.ts'
import css from './redact-dialog.module.css'

interface DraftBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

function draftRectangle(draft: DraftBox): RedactRegion | null {
  return normalizeRedactRect(draft.x0, draft.y0, draft.x1, draft.y1)
}

export function RedactDialog({ target, api, onClose, onSave }: {
  target: QuickEditTarget
  api?: ImageGenApi
  onClose: () => void
  onSave?: (image: GeneratedImage) => void | Promise<void>
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [source, setSource] = useState<HTMLCanvasElement | null>(null)
  const [preview, setPreview] = useState('')
  const [regions, setRegions] = useState<readonly RedactRegion[]>([])
  const [style, setStyle] = useState<RedactStyle>('mosaic')
  const [draft, setDraft] = useState<DraftBox | null>(null)
  const draftRef = useRef<DraftBox | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [autoNote, setAutoNote] = useState('')
  const [detecting, setDetecting] = useState(false)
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
    setRegions([])
    setDraft(null)
    draftRef.current = null
    setError('')
    setAutoNote('')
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
    const timer = window.setTimeout(() => {
      try {
        const canvas = applyRedaction(source, regions, style)
        if (id === runId.current) setPreview(canvasToDataUrl(canvas))
      } catch (caught) {
        if (id === runId.current) setError(caught instanceof Error ? caught.message : String(caught))
      } finally {
        if (id === runId.current) setBusy(false)
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [source, regions, style])

  const pointOf = (event: React.PointerEvent<HTMLDivElement>): { x: number; y: number } => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    }
  }

  const pointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const point = pointOf(event)
    const next = { x0: point.x, y0: point.y, x1: point.x, y1: point.y }
    draftRef.current = next
    setDraft(next)
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* pointer capture is best-effort */ }
  }

  const pointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const current = draftRef.current
    if (current === null) return
    const point = pointOf(event)
    const next = { ...current, x1: point.x, y1: point.y }
    draftRef.current = next
    setDraft(next)
  }

  const pointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    const current = draftRef.current
    if (current === null) return
    const point = pointOf(event)
    draftRef.current = null
    setDraft(null)
    const region = normalizeRedactRect(current.x0, current.y0, point.x, point.y)
    if (region !== null) setRegions(list => [...list, region])
  }

  const pointerCancel = (): void => {
    draftRef.current = null
    setDraft(null)
  }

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

  const detectAuto = (): void => {
    if (api === undefined || source === null || detecting) return
    setDetecting(true)
    setError('')
    setAutoNote('')
    const dataUrl = canvasToDataUrl(source)
    api.detectPrivacy({ dataUrl }).then((result) => {
      const found = result.regions.map(region => ({ x: region.x, y: region.y, width: region.width, height: region.height }))
      if (found.length === 0) {
        setAutoNote(tt('redact.autoNone'))
        return
      }
      setRegions(list => [...list, ...found])
      setAutoNote(tt('redact.autoFound', { count: found.length }))
    }).catch((caught) => {
      setError(tt('redact.autoFailed', { error: caught instanceof Error ? caught.message : String(caught) }))
    }).finally(() => { setDetecting(false) })
  }

  const draftRect = draft === null ? null : draftRectangle(draft)

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.panel}>
        <header className={css.header}>
          <h2 id={heading}>{tt('redact.title')}</h2>
          <button type="button" className={css.close} onClick={onClose} aria-label={tt('redact.close')}>×</button>
        </header>
        <p className={css.hint}>{tt('redact.hint')}</p>
        <div className={css.stage}>
          {preview !== '' || target.dataUrl !== '' ? <img className={css.preview} src={preview !== '' ? preview : target.dataUrl} alt="" draggable={false} /> : null}
          {source === null ? <div className={css.loading}>{error === '' ? tt('redact.loading') : ''}</div> : null}
          {source !== null ? (
            <div className={css.overlay} data-redact-overlay=""
              onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel}>
              {regions.map((region, index) => (
                <span key={`${region.x}-${region.y}-${index}`} className={css.region}
                  style={{ left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.width * 100}%`, height: `${region.height * 100}%` }} />
              ))}
              {draftRect !== null ? (
                <span className={`${css.region} ${css.draft}`}
                  style={{ left: `${draftRect.x * 100}%`, top: `${draftRect.y * 100}%`, width: `${draftRect.width * 100}%`, height: `${draftRect.height * 100}%` }} />
              ) : null}
            </div>
          ) : null}
          {busy && preview !== '' ? <span className={css.working}>{tt('redact.working')}</span> : null}
        </div>
        {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
        <div className={css.controls}>
          <div className={css.styles} role="group" aria-label={tt('redact.style')}>
            {REDACT_STYLES.map(item => (
              <button key={item.id} type="button" className={css.styleButton} data-redact-style={item.id}
                data-active={style === item.id || undefined} aria-pressed={style === item.id}
                onClick={() => { setStyle(item.id) }}>
                {tt(item.labelKey)}
              </button>
            ))}
          </div>
          <div className={css.row}>
            <button type="button" data-redact-undo="" disabled={regions.length === 0}
              onClick={() => { setRegions(list => list.slice(0, -1)) }}>{tt('redact.undo')}</button>
            <button type="button" data-redact-clear="" disabled={regions.length === 0}
              onClick={() => { setRegions([]) }}>{tt('redact.clear')}</button>
            {api !== undefined ? (
              <button type="button" data-redact-auto="" disabled={source === null || detecting}
                onClick={detectAuto}>{detecting ? tt('redact.autoBusy') : tt('redact.auto')}</button>
            ) : null}
            <span className={css.count}>{tt('redact.count', { n: regions.length })}</span>
          </div>
          {autoNote !== '' ? <p className={css.hint} data-redact-note="">{autoNote}</p> : null}
        </div>
        <footer className={css.footer}>
          <button type="button" disabled={preview === ''} onClick={() => { const image = editedImage(); if (image !== null) downloadImage(image, 'dsh-image-redact') }}>{tt('download')}</button>
          <button type="button" disabled={preview === ''} onClick={() => { const image = editedImage(); if (image !== null) void saveImageToAlbum(image, 'dsh-image-redact') }}>{tt('album.save')}</button>
          {onSave !== undefined ? (
            <button type="button" className={css.primary} data-redact-save="" disabled={preview === '' || saving} onClick={saveToGallery}>{tt('quickEdit.saveGallery')}</button>
          ) : null}
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
