import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GeneratedImage } from '../protocol.ts'
import { tt } from './helpers.ts'
import { copyGeneratedImage } from './image-clipboard.ts'
import { downloadImage } from './result-board.ts'
import { DEMO_IMAGE_LIMIT, demoDimensions, renderDemoImages } from './demo-images.ts'
import css from './demo-images-dialog.module.css'

/**
 * Present local abstract samples without consuming upstream credit. The images
 * stay in this dialog and are never written to history or the gallery.
 */
export function DemoImagesDialog({ initialPrompt, size, count, onClose }: {
  initialPrompt: string
  size: string
  count: number
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [prompt, setPrompt] = useState(initialPrompt.trim() === '' ? tt('demo.samplePrompt') : initialPrompt)
  const [amount, setAmount] = useState(Math.min(DEMO_IMAGE_LIMIT, Math.max(1, Math.trunc(count) || 1)))
  const [images, setImages] = useState<GeneratedImage[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const runId = useRef(0)

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => {
      runId.current += 1
      if (typeof element.close === 'function') element.close()
    }
  }, [])

  const generate = async (): Promise<void> => {
    const id = ++runId.current
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const dimensions = demoDimensions(size)
      const rendered = await renderDemoImages({
        prompt: prompt.trim() === '' ? tt('demo.samplePrompt') : prompt,
        count: amount,
        width: dimensions.width,
        height: dimensions.height,
        label: tt('demo.watermark'),
      })
      if (id === runId.current) setImages(rendered)
    } catch {
      if (id === runId.current) setError(tt('demo.error'))
    } finally {
      if (id === runId.current) setBusy(false)
    }
  }

  useEffect(() => {
    void generate()
    // Generate once when the dialog opens; later runs use the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const copy = async (image: GeneratedImage): Promise<void> => {
    try {
      await copyGeneratedImage(image)
      setNotice(tt('image.copied'))
    } catch {
      setNotice(tt('image.copyFailed'))
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.form}>
        <h2 id={heading}>{tt('demo.title')}</h2>
        <p className={css.hint}>{tt('demo.hint')}</p>
        <label className={css.field}>
          <span>{tt('demo.prompt')}</span>
          <textarea rows={3} value={prompt} onChange={event => { setPrompt(event.target.value) }} />
        </label>
        <div className={css.controls}>
          <label className={css.field}>
            <span>{tt('demo.count')}</span>
            <select value={amount} onChange={event => { setAmount(Number(event.target.value)) }}>
              {Array.from({ length: DEMO_IMAGE_LIMIT }, (_, index) => index + 1).map(value => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <span className={css.hint}>{tt('demo.size', { size: size === 'auto' ? 'auto' : size })}</span>
          <button type="button" className={css.primary} disabled={busy} onClick={() => { void generate() }}>{busy ? tt('demo.generating') : tt('demo.generate')}</button>
        </div>
        {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
        {notice !== null ? <p className={css.notice} role="status">{notice}</p> : null}
        {busy && images.length === 0 ? <p className={css.empty} role="status">{tt('demo.generating')}</p> : null}
        {images.length > 0 ? (
          <ul className={css.grid}>
            {images.map((image, index) => {
              const src = `data:${image.mime};base64,${image.b64}`
              return (
                <li key={index} className={css.item}>
                  <img src={src} alt={tt('demo.imageAlt', { index: index + 1 })} />
                  <div className={css.itemActions}>
                    <button type="button" onClick={() => { downloadImage(image, `demo-${index + 1}`) }}>{tt('download')}</button>
                    <button type="button" onClick={() => { void copy(image) }}>{tt('image.copy')}</button>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : null}
        <footer>
          <button type="button" onClick={onClose}>{tt('demo.close')}</button>
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
