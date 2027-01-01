import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import type { GenerateRequest, GeneratedImage, HistoryEntry } from '../protocol.ts'
import type { ImageGenKey } from './locales.ts'
import { imageProvenance } from './png-metadata.ts'
import css from './image-metadata-dialog.module.css'

const FIELD_ROWS: ReadonlyArray<[string, ImageGenKey]> = [
  ['model', 'metadata.field.model'],
  ['channel', 'metadata.field.channel'],
  ['size', 'metadata.field.size'],
  ['quality', 'metadata.field.quality'],
  ['qualityTier', 'metadata.field.qualityTier'],
  ['detail', 'metadata.field.detail'],
  ['mode', 'metadata.field.mode'],
  ['n', 'metadata.field.n'],
  ['createdAt', 'metadata.field.createdAt'],
  ['durationMs', 'metadata.field.durationMs'],
  ['historyId', 'metadata.field.historyId'],
  ['channelId', 'metadata.field.channelId'],
  ['generator', 'metadata.field.generator'],
  ['version', 'metadata.field.version'],
]

function formatValue(key: string, value: string): string {
  if (key === 'createdAt') {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date.toLocaleString()
  }
  if (key === 'durationMs') {
    const ms = Number(value)
    if (Number.isFinite(ms)) return `${(ms / 1000).toFixed(1)} s`
  }
  return value
}

/**
 * "Generation info" dialog: shows the prompt and parameters carried by a
 * generated image, both on screen and (for PNG downloads) in the file's
 * `dsh-imagegen.*` metadata chunks. Purely local; nothing leaves the browser.
 */
export function ImageMetadataDialog({ image, source, onApply, onClose }: {
  image?: Partial<GeneratedImage>
  source?: GenerateRequest | HistoryEntry
  onApply?: () => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const metadata = useMemo(() => imageProvenance(image, source), [image, source])
  const [copied, setCopied] = useState(false)
  const prompt = metadata.prompt ?? ''

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const copyPrompt = async (): Promise<void> => {
    if (prompt === '') return
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      window.setTimeout(() => { setCopied(false) }, 1600)
    } catch {
      setCopied(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.panel}>
        <header className={css.header}>
          <h2 id={heading}>{tt('metadata.title')}</h2>
          <button type="button" className={css.close} onClick={onClose} aria-label={tt('metadata.close')}>×</button>
        </header>
        <p className={css.hint}>{tt('metadata.hint')}</p>
        {Object.keys(metadata).length === 0
          ? <p className={css.empty}>{tt('metadata.empty')}</p>
          : <>
            {prompt !== '' && (
              <section className={css.promptBlock}>
                <div className={css.promptHead}>
                  <span className={css.label}>{tt('metadata.field.prompt')}</span>
                  <button type="button" className={css.ghostButton} onClick={() => { void copyPrompt() }}>
                    {copied ? tt('metadata.copied') : tt('metadata.copyPrompt')}
                  </button>
                </div>
                <p className={css.promptText}>{prompt}</p>
              </section>
            )}
            {metadata.revisedPrompt !== undefined && metadata.revisedPrompt !== prompt && (
              <section className={css.promptBlock}>
                <span className={css.label}>{tt('metadata.field.revisedPrompt')}</span>
                <p className={css.promptText}>{metadata.revisedPrompt}</p>
              </section>
            )}
            <dl className={css.rows}>
              {FIELD_ROWS.filter(([key]) => metadata[key] !== undefined).map(([key, label]) => (
                <div key={key} className={css.row}>
                  <dt>{tt(label)}</dt>
                  <dd title={metadata[key]}>{formatValue(key, metadata[key]!)}</dd>
                </div>
              ))}
            </dl>
          </>}
        <footer className={css.footer}>
          {onApply !== undefined && <button type="button" className={css.primary} onClick={onApply}>{tt('metadata.apply')}</button>}
          <button type="button" className={css.ghostButton} onClick={onClose}>{tt('metadata.close')}</button>
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
