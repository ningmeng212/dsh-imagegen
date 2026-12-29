import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage, tt } from './helpers.ts'
import type { HistoryEntry } from '../protocol.ts'
import { createZipStore } from '../zip-store.ts'
import { downloadBlob } from './result-board.ts'
import {
  MAX_PORTFOLIO_IMAGES,
  PORTFOLIO_THEMES,
  buildPortfolioHtml,
  buildPortfolioManifest,
  normalizePortfolioOptions,
  portfolioDownloadName,
  portfolioImageName,
  type PortfolioItem,
  type PortfolioOptions,
  type PortfolioTheme,
} from './portfolio.ts'
import css from './portfolio-dialog.module.css'

const THEME_KEYS: Record<PortfolioTheme, Parameters<typeof tt>[0]> = {
  gallery: 'portfolio.theme.gallery',
  editorial: 'portfolio.theme.editorial',
  dark: 'portfolio.theme.dark',
}

async function fetchImageBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim())
  return new Uint8Array(await response.arrayBuffer())
}

export function PortfolioDialog({ entries, onClose }: {
  entries: HistoryEntry[]
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [title, setTitle] = useState(tt('portfolio.defaultTitle'))
  const [subtitle, setSubtitle] = useState('')
  const [theme, setTheme] = useState<PortfolioTheme>('gallery')
  const [showPrompt, setShowPrompt] = useState(true)
  const [showModel, setShowModel] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const images = entries.flatMap(entry => entry.images.map((image, imageIndex) => ({ entry, image, imageIndex })))
  const tooMany = images.length > MAX_PORTFOLIO_IMAGES
  const empty = images.length === 0

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const close = (): void => { if (!busy) onClose() }

  const exportPortfolio = async (): Promise<void> => {
    if (busy || empty || tooMany) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const options: PortfolioOptions = normalizePortfolioOptions({ title, subtitle, theme, showPrompt, showModel })
      const files: { name: string; data: Uint8Array }[] = []
      const items: PortfolioItem[] = []
      let ordinal = 0
      for (const entry of entries) {
        for (const [imageIndex, image] of entry.images.entries()) {
          ordinal += 1
          const name = portfolioImageName(ordinal, entry, imageIndex, image.mime)
          const data = await fetchImageBytes(image.url)
          files.push({ name, data })
          items.push({ entry, imageIndex, src: name })
        }
      }
      const encoder = new TextEncoder()
      files.push({ name: 'index.html', data: encoder.encode(buildPortfolioHtml(options, items)) })
      files.push({ name: 'portfolio.json', data: encoder.encode(buildPortfolioManifest(options, items)) })
      files.push({ name: 'README.txt', data: encoder.encode(tt('portfolio.readme')) })
      const zip = createZipStore(files)
      downloadBlob(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), portfolioDownloadName())
      setMessage(tt('portfolio.done', { count: items.length }))
    } catch (caught) {
      setError(tt('portfolio.failed', { error: errorMessage(caught) }))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading} onCancel={event => { event.preventDefault(); close() }} onClose={() => { if (!busy) onClose() }}>
      <div className={css.form}>
        <h2 id={heading}>{tt('portfolio.title')}</h2>
        <p className={css.hint}>{tt('portfolio.hint', { count: images.length })}</p>
        <p className={css.privacy}>{tt('portfolio.privacy')}</p>

        <label className={css.field}>
          <span>{tt('portfolio.titleLabel')}</span>
          <input className={css.input} value={title} onChange={event => { setTitle(event.target.value) }} placeholder={tt('portfolio.titlePlaceholder')} maxLength={80} disabled={busy} />
        </label>
        <label className={css.field}>
          <span>{tt('portfolio.subtitleLabel')}</span>
          <input className={css.input} value={subtitle} onChange={event => { setSubtitle(event.target.value) }} placeholder={tt('portfolio.subtitlePlaceholder')} maxLength={240} disabled={busy} />
        </label>
        <label className={css.field}>
          <span>{tt('portfolio.theme')}</span>
          <select className={css.input} value={theme} onChange={event => { setTheme(event.target.value as PortfolioTheme) }} disabled={busy}>
            {PORTFOLIO_THEMES.map(option => (
              <option key={option.id} value={option.id}>{tt(THEME_KEYS[option.id])}</option>
            ))}
          </select>
        </label>

        <fieldset className={css.options} disabled={busy}>
          <legend>{tt('portfolio.metadata')}</legend>
          <label className={css.check}>
            <input type="checkbox" checked={showPrompt} onChange={event => { setShowPrompt(event.target.checked) }} />
            <span>{tt('portfolio.showPrompt')}</span>
          </label>
          <label className={css.check}>
            <input type="checkbox" checked={showModel} onChange={event => { setShowModel(event.target.checked) }} />
            <span>{tt('portfolio.showModel')}</span>
          </label>
        </fieldset>

        {empty ? <p className={css.error}>{tt('portfolio.empty')}</p> : null}
        {tooMany ? <p className={css.error}>{tt('portfolio.tooMany', { max: MAX_PORTFOLIO_IMAGES, count: images.length })}</p> : null}
        {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
        {message !== '' ? <p className={css.message} role="status">{message}</p> : null}

        <div className={css.footer}>
          <button type="button" onClick={close} disabled={busy}>{tt('portfolio.cancel')}</button>
          <button type="button" className={css.primary} onClick={() => { void exportPortfolio() }} disabled={busy || empty || tooMany}>{busy ? tt('portfolio.working') : tt('portfolio.export')}</button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
