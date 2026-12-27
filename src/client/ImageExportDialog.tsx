import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, X } from 'lucide-react'
import type { GeneratedImage } from '../protocol.ts'
import { tt } from './helpers.ts'
import { bytesFromBase64, downloadBlob, downloadImage } from './result-board.ts'
import {
  EXPORT_IMAGE_FORMATS,
  clampExportQuality,
  clampExportScale,
  exportExtensionFor,
  exportFilename,
  exportMimeFor,
  scaledDimensions,
  type ExportImageFormat,
} from './image-postprocess.ts'
import css from './image-export-dialog.module.css'

const SCALES = [0.25, 0.5, 0.75, 1, 1.5, 2] as const

function loadHtmlImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => { resolve(image) }
    image.onerror = () => { reject(new Error('image decode failed')) }
    image.src = source
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => { blob === null ? reject(new Error('image encode failed')) : resolve(blob) }, mime, quality)
  })
}

export function ImageExportDialog({ image, onClose }: { image: GeneratedImage; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [format, setFormat] = useState<ExportImageFormat>('original')
  const [quality, setQuality] = useState(0.92)
  const [scale, setScale] = useState(1)
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(
    image.width !== undefined && image.height !== undefined ? { width: image.width, height: image.height } : null,
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const source = useMemo(() => `data:${image.mime};base64,${image.b64}`, [image])

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  useEffect(() => {
    let alive = true
    void loadHtmlImage(source).then(decoded => {
      if (alive) setNatural({ width: decoded.naturalWidth, height: decoded.naturalHeight })
    }, () => { /* keep the declared size if the browser cannot decode */ })
    return () => { alive = false }
  }, [source])

  const outputMime = exportMimeFor(format, image.mime)
  const safeScale = clampExportScale(scale)
  const dimensions = scaledDimensions(natural?.width ?? image.width ?? 1, natural?.height ?? image.height ?? 1, format === 'original' ? 1 : safeScale)
  const lossy = format === 'jpeg' || format === 'webp'

  const save = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (format === 'original') {
        downloadImage(image, 'dsh-imagegen')
        onClose()
        return
      }
      const decoded = await loadHtmlImage(source)
      const canvas = document.createElement('canvas')
      canvas.width = dimensions.width
      canvas.height = dimensions.height
      const context = canvas.getContext('2d')
      if (context === null) throw new Error('canvas unavailable')
      if (outputMime === 'image/jpeg') {
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
      }
      context.drawImage(decoded, 0, 0, canvas.width, canvas.height)
      const blob = await canvasToBlob(canvas, outputMime, clampExportQuality(quality))
      downloadBlob(blob, exportFilename('dsh-imagegen', outputMime))
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const originalBytes = Math.floor(image.b64.length * 0.75)
  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.content}>
        <div className={css.top}>
          <div>
            <h2 id={heading}>{tt('export.title')}</h2>
            <p className={css.hint}>{tt('export.hint')}</p>
          </div>
          <button type="button" className={css.close} aria-label={tt('preview.close')} onClick={onClose}><X size={20} /></button>
        </div>
        <div className={css.grid}>
          <label>{tt('export.format')}
            <select value={format} onChange={event => { setFormat(event.target.value as ExportImageFormat) }}>
              {EXPORT_IMAGE_FORMATS.map(option => (
                <option key={option} value={option}>
                  {option === 'original' ? tt('export.formatOriginal')
                    : option === 'png' ? tt('export.formatPng')
                      : option === 'jpeg' ? tt('export.formatJpeg') : tt('export.formatWebp')}
                </option>
              ))}
            </select>
          </label>
          <label>{tt('export.scale')}
            <select value={scale} disabled={format === 'original'} onChange={event => { setScale(Number(event.target.value)) }}>
              {SCALES.map(option => <option key={option} value={option}>{Math.round(option * 100)}%</option>)}
            </select>
          </label>
          <label>{tt('export.quality')}
            <input type="range" min={0.1} max={1} step={0.01} value={quality} disabled={!lossy}
              onChange={event => { setQuality(Number(event.target.value)) }} />
            <span className={css.qualityValue}>{lossy ? Math.round(quality * 100) + '%' : '—'}</span>
          </label>
        </div>
        <p className={css.dimensions} data-export-dimensions="">
          {tt('export.dimensions', { width: dimensions.width, height: dimensions.height, fromWidth: natural?.width ?? image.width ?? 1, fromHeight: natural?.height ?? image.height ?? 1 })}
        </p>
        <p className={css.hint}>
          {format === 'original'
            ? tt('export.originalHint', { size: (originalBytes / 1024).toFixed(0) })
            : tt('export.convertedHint', { ext: exportExtensionFor(outputMime), size: (bytesFromBase64(image.b64).length / 1024).toFixed(0) })}
        </p>
        {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
        <div className={css.actions}>
          <button type="button" className={css.secondary} onClick={onClose}>{tt('preview.close')}</button>
          <button type="button" className={css.primary} disabled={busy} onClick={() => { void save() }}>
            <Download size={16} aria-hidden="true" />{busy ? tt('export.working') : tt('export.save')}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
