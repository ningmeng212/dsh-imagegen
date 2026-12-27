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
import { CROP_RATIOS, cropRectFor, cropSuffix, gridFocusFromLuminance, type CropFocus, type CropRatioId } from './image-crop.ts'
import { createZipStore } from '../zip-store.ts'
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

/** Sample a small luminance grid and estimate the subject focus point. */
function smartFocusFor(image: HTMLImageElement): CropFocus {
  try {
    const maxSide = 64
    const factor = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.max(3, Math.round(image.naturalWidth * factor))
    const height = Math.max(3, Math.round(image.naturalHeight * factor))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (context === null) return { x: 0.5, y: 0.5 }
    context.drawImage(image, 0, 0, width, height)
    const pixels = context.getImageData(0, 0, width, height).data
    const luminance = new Array<number>(width * height)
    for (let index = 0; index < luminance.length; index += 1) {
      const offset = index * 4
      luminance[index] = 0.2126 * (pixels[offset] ?? 0) + 0.7152 * (pixels[offset + 1] ?? 0) + 0.0722 * (pixels[offset + 2] ?? 0)
    }
    return gridFocusFromLuminance(luminance, width, height)
  } catch {
    return { x: 0.5, y: 0.5 }
  }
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
  const [ratios, setRatios] = useState<Set<CropRatioId>>(() => new Set())
  const [smartFocus, setSmartFocus] = useState(true)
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
  const naturalWidth = natural?.width ?? image.width ?? 1
  const naturalHeight = natural?.height ?? image.height ?? 1
  const selectedRatios = CROP_RATIOS.filter(option => ratios.has(option.id))
  const previewRect = selectedRatios.length > 0
    ? cropRectFor(naturalWidth, naturalHeight, selectedRatios[0]!.ratio)
    : { width: naturalWidth, height: naturalHeight }
  const dimensions = scaledDimensions(previewRect.width, previewRect.height, format === 'original' ? 1 : safeScale)
  const lossy = format === 'jpeg' || format === 'webp'
  const cropMime = format !== 'original'
    ? outputMime
    : image.mime === 'image/jpeg' || image.mime === 'image/webp' ? image.mime : 'image/png'

  const toggleRatio = (id: CropRatioId): void => {
    setRatios(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const save = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (format === 'original' && selectedRatios.length === 0) {
        downloadImage(image, 'dsh-imagegen')
        onClose()
        return
      }
      const decoded = await loadHtmlImage(source)
      const focus = smartFocus ? smartFocusFor(decoded) : { x: 0.5, y: 0.5 }
      const outputs = selectedRatios.length > 0
        ? selectedRatios.map(option => ({ option, rect: cropRectFor(decoded.naturalWidth, decoded.naturalHeight, option.ratio, focus) }))
        : [{ option: null, rect: { x: 0, y: 0, width: decoded.naturalWidth, height: decoded.naturalHeight } }]
      const files: { name: string; data: Uint8Array }[] = []
      for (const { option, rect } of outputs) {
        const size = scaledDimensions(rect.width, rect.height, format === 'original' ? 1 : safeScale)
        const canvas = document.createElement('canvas')
        canvas.width = size.width
        canvas.height = size.height
        const context = canvas.getContext('2d')
        if (context === null) throw new Error('canvas unavailable')
        if (cropMime === 'image/jpeg') {
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, canvas.width, canvas.height)
        }
        context.drawImage(decoded, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height)
        const blob = await canvasToBlob(canvas, cropMime, clampExportQuality(quality))
        const name = exportFilename(option === null ? 'dsh-imagegen' : `dsh-imagegen-${cropSuffix(option)}`, cropMime)
        if (outputs.length === 1) downloadBlob(blob, name)
        else files.push({ name, data: new Uint8Array(await blob.arrayBuffer()) })
      }
      if (files.length > 1) {
        const zip = createZipStore(files)
        downloadBlob(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), `dsh-imagegen-crops-${new Date().toISOString().slice(0, 10)}.zip`)
      }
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
        <div className={css.cropSection}>
          <span className={css.cropLabel}>{tt('export.crop')}</span>
          <div className={css.cropOptions}>
            {CROP_RATIOS.map(option => (
              <button key={option.id} type="button" className={css.cropOption}
                aria-pressed={ratios.has(option.id)} onClick={() => { toggleRatio(option.id) }}>
                {option.label}
              </button>
            ))}
          </div>
          <label className={css.focusToggle}>
            <input type="checkbox" checked={smartFocus} onChange={event => { setSmartFocus(event.target.checked) }} />
            {tt('export.smartFocus')}
          </label>
          <p className={css.hint}>{tt('export.cropHint')}</p>
        </div>
        <p className={css.dimensions} data-export-dimensions="">
          {tt('export.dimensions', { width: dimensions.width, height: dimensions.height, fromWidth: natural?.width ?? image.width ?? 1, fromHeight: natural?.height ?? image.height ?? 1 })}
        </p>
        {selectedRatios.length > 1 ? <p className={css.cropCount}>{tt('export.cropCount', { count: selectedRatios.length })}</p> : null}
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
