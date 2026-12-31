import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GeneratedImage } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import { errorMessage, tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import { downloadImage } from './result-board.ts'
import {
  MULTITURN_MAX_ROUNDS,
  appendMultiTurnRound,
  buildMultiTurnRequest,
  createMultiTurnRound,
  validateMultiTurnInstruction,
  type MultiTurnBase,
  type MultiTurnRound,
} from './multiturn-edit.ts'
import css from './multiturn-edit-dialog.module.css'

interface ResolvedImage {
  image: GeneratedImage
  src: string
}

async function resolveSource(image: GeneratedImage, src: string): Promise<ResolvedImage> {
  if (image.b64 !== '') return { image, src: `data:${image.mime || 'image/png'};base64,${image.b64}` }
  let dataUrl = src
  if (!src.startsWith('data:')) {
    const response = await fetch(src, { cache: 'no-store', credentials: 'same-origin' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const blob = await response.blob()
    dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => { resolve(String(reader.result)) }
      reader.onerror = () => { reject(new Error(tt('multiturn.loadError'))) }
      reader.readAsDataURL(blob)
    })
  }
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new Error(tt('multiturn.loadError'))
  const header = dataUrl.slice(5, dataUrl.indexOf(';'))
  return {
    image: { ...image, b64: dataUrl.slice(comma + 1), mime: image.mime || header || 'image/png' },
    src: dataUrl,
  }
}

export function MultiTurnEditDialog({ api, image, src, base, onClose }: {
  api: ImageGenApi
  image: GeneratedImage
  src: string
  base: MultiTurnBase
  onClose: () => void
}): React.JSX.Element {
  useImageGenLanguageTick()
  const dialog = useRef<HTMLDialogElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const heading = useId()
  const [rounds, setRounds] = useState<MultiTurnRound[]>([])
  const [instruction, setInstruction] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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
    setError('')
    setRounds([])
    void resolveSource(image, src).then(resolved => {
      if (cancelled) return
      setRounds([createMultiTurnRound('', resolved.image)])
    }).catch(caught => {
      if (!cancelled) setError(errorMessage(caught))
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [image, src])

  useEffect(() => {
    const element = listRef.current
    if (element !== null) element.scrollTop = element.scrollHeight
  }, [rounds])

  const latest = rounds[rounds.length - 1]
  const reachedLimit = rounds.length >= MULTITURN_MAX_ROUNDS

  const send = async (): Promise<void> => {
    if (busy || loading || latest === undefined) return
    if (reachedLimit) {
      setError(tt('multiturn.roundLimit'))
      return
    }
    const invalid = validateMultiTurnInstruction(instruction)
    if (invalid !== undefined) {
      setError(tt(invalid === 'empty' ? 'multiturn.empty' : 'multiturn.tooLong'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await api.generate(buildMultiTurnRequest(latest.image, instruction, base))
      const resultImage = result.images[0]
      if (resultImage === undefined) throw new Error(tt('multiturn.noImage'))
      const round = createMultiTurnRound(instruction.trim(), resultImage)
      setRounds(previous => appendMultiTurnRound(previous, round))
      setInstruction('')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.form}>
        <header className={css.header}>
          <div>
            <h2 id={heading}>{tt('multiturn.title')}</h2>
            <p className={css.hint}>{tt('multiturn.hint')}</p>
          </div>
          <button type="button" className={css.secondary} onClick={onClose}>{tt('multiturn.close')}</button>
        </header>

        <div ref={listRef} className={css.rounds} data-multiturn-rounds="">
          {loading ? <p className={css.notice}>{tt('multiturn.loading')}</p> : null}
          {rounds.map((round, index) => (
            <article key={round.id} className={css.round} data-multiturn-round={index}>
              <div className={css.roundMeta}>
                <strong>{index === 0 ? tt('multiturn.initial') : tt('multiturn.round', { n: index })}</strong>
                <span>{round.image.model ?? ''}</span>
              </div>
              <img className={css.image} src={round.previewSrc} alt={round.prompt || tt('multiturn.initial')} />
              {round.prompt === '' ? null : <p className={css.prompt}>{round.prompt}</p>}
            </article>
          ))}
        </div>

        {error === '' ? null : <p className={css.error} role="alert">{error}</p>}

        <div className={css.composer}>
          <textarea ref={inputRef} className={css.input} value={instruction} maxLength={2000}
            placeholder={tt('multiturn.placeholder')} disabled={busy || loading}
            onChange={event => { setInstruction(event.target.value) }}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                void send()
              }
            }} />
          <div className={css.actions}>
            <span className={css.counter}>{rounds.length}/{MULTITURN_MAX_ROUNDS}</span>
            {latest === undefined ? null : (
              <button type="button" className={css.secondary} disabled={busy || loading}
                onClick={() => { downloadImage(latest.image, 'dsh-image-multiturn') }}>
                {tt('multiturn.downloadLatest')}
              </button>
            )}
            <button type="button" className={css.primary} disabled={busy || loading || reachedLimit}
              onClick={() => { void send() }}>
              {busy ? tt('multiturn.sending') : tt('multiturn.send')}
            </button>
          </div>
          {reachedLimit ? <p className={css.notice}>{tt('multiturn.roundLimit')}</p> : null}
          <p className={css.notice}>{tt('multiturn.requestNote')}</p>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
