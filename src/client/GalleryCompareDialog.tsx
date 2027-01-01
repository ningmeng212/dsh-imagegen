import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { HistoryEntry } from '../protocol.ts'
import { clampComparePosition, compareCompositeLayout } from './gallery-compare.ts'
import { errorMessage, tt } from './helpers.ts'
import { downloadBlob } from './result-board.ts'
import css from './gallery-compare-dialog.module.css'

async function loadEntryPreview(entry: HistoryEntry): Promise<string> {
  const ref = entry.images[0]
  if (ref === undefined) throw new Error(tt('gallery.compareNoImage'))
  const response = await fetch(ref.url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return URL.createObjectURL(await response.blob())
}

/** Full-size A/B slider comparison for two saved gallery entries. */
export function GalleryCompareDialog({ left, right, onClose }: {
  left: HistoryEntry
  right: HistoryEntry
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [position, setPosition] = useState(50)
  const [flipped, setFlipped] = useState(false)
  const [leftSrc, setLeftSrc] = useState<string | null>(null)
  const [rightSrc, setRightSrc] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [exportBusy, setExportBusy] = useState(false)

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  useEffect(() => {
    let disposed = false
    const urls: string[] = []
    setError('')
    setLeftSrc(null)
    setRightSrc(null)
    void (async () => {
      try {
        const [first, second] = await Promise.all([loadEntryPreview(left), loadEntryPreview(right)])
        if (disposed) {
          URL.revokeObjectURL(first)
          URL.revokeObjectURL(second)
          return
        }
        urls.push(first, second)
        setLeftSrc(first)
        setRightSrc(second)
      } catch (caught) {
        if (!disposed) setError(errorMessage(caught))
      }
    })()
    return () => {
      disposed = true
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [left.id, right.id])

  const first = flipped ? right : left
  const second = flipped ? left : right
  const firstSrc = flipped ? rightSrc : leftSrc
  const secondSrc = flipped ? leftSrc : rightSrc

  const loadImage = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => { resolve(image) }
    image.onerror = () => { reject(new Error(tt('gallery.compareExportFailed'))) }
    image.src = src
  })

  const exportComposite = async (): Promise<void> => {
    if (exportBusy || firstSrc === null || secondSrc === null) return
    setExportBusy(true)
    setError('')
    try {
      const [firstImage, secondImage] = await Promise.all([loadImage(firstSrc), loadImage(secondSrc)])
      const layout = compareCompositeLayout(
        { width: firstImage.naturalWidth, height: firstImage.naturalHeight },
        { width: secondImage.naturalWidth, height: secondImage.naturalHeight },
      )
      const canvas = document.createElement('canvas')
      canvas.width = layout.width
      canvas.height = layout.height
      const context = canvas.getContext('2d')
      if (context === null) throw new Error(tt('gallery.compareExportFailed'))
      context.fillStyle = '#111114'
      context.fillRect(0, 0, layout.width, layout.height)
      context.drawImage(firstImage, layout.first.x, layout.first.y, layout.first.width, layout.first.height)
      context.drawImage(secondImage, layout.second.x, layout.second.y, layout.second.width, layout.second.height)
      context.fillStyle = '#ffffff'
      context.font = `600 ${Math.round(layout.headerHeight * 0.55)}px sans-serif`
      context.textBaseline = 'middle'
      context.fillText('A', layout.first.x, layout.padding + layout.headerHeight / 2)
      context.fillText('B', layout.second.x, layout.padding + layout.headerHeight / 2)
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(result => {
          if (result === null) reject(new Error(tt('gallery.compareExportFailed')))
          else resolve(result)
        }, 'image/png')
      })
      downloadBlob(blob, `dsh-imagegen-compare-${Date.now()}.png`)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setExportBusy(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading} data-gallery-compare-dialog=""
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.body}>
        <header className={css.header}>
          <h2 id={heading}>{tt('gallery.compareTitle')}</h2>
          <p className={css.hint}>{tt('gallery.compareHint')}</p>
        </header>
        {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
        {firstSrc !== null && secondSrc !== null ? (
          <div className={css.stage} data-gallery-compare-stage="">
            <img className={css.baseImage} src={secondSrc} alt={tt('gallery.compareB')} title={second.prompt} />
            <img className={css.overlayImage} src={firstSrc} alt={tt('gallery.compareA')} title={first.prompt}
              style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }} />
            <span className={css.badgeA} aria-hidden="true">A</span>
            <span className={css.badgeB} aria-hidden="true">B</span>
          </div>
        ) : error === '' ? <p className={css.loading} role="status">{tt('gallery.compareLoading')}</p> : null}
        <label className={css.sliderLabel}>
          <input type="range" className={css.sliderRange} min={0} max={100} step={1} value={position}
            aria-label={tt('gallery.compareSlider')}
            onChange={event => { setPosition(clampComparePosition(Number(event.target.value))) }} />
          <span>{tt('gallery.comparePosition', { percent: position })}</span>
        </label>
        <footer className={css.footer}>
          <button type="button" data-gallery-compare-swap="" onClick={() => { setFlipped(current => !current) }}>{tt('gallery.compareSwap')}</button>
          <button type="button" data-gallery-compare-export="" disabled={firstSrc === null || secondSrc === null || exportBusy} onClick={() => { void exportComposite() }}>
            {exportBusy ? tt('gallery.compareExporting') : tt('gallery.compareExport')}
          </button>
          <button type="button" className={css.primary} onClick={onClose}>{tt('gallery.compareClose')}</button>
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
