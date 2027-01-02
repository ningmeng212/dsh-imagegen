import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage, tt } from './helpers.ts'
import type { GenerateRequest, GeneratedImage } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import { createZipStore } from '../zip-store.ts'
import { bytesFromBase64, downloadBlob, downloadImage, imageExtension } from './result-board.ts'
import {
  MAX_STORYBOARD_SHOTS,
  STORYBOARD_CAMERAS,
  STORYBOARD_STYLES,
  STORYBOARD_TEXT_LIMIT,
  normalizeStoryboardCamera,
  normalizeStoryboardDuration,
  normalizeStoryboardStyle,
  parseStoryboard,
  rebuildStoryboardPrompts,
  refreshStoryboardPrompt,
  storyboardExportJson,
  storyboardFileBase,
  storyboardMarkdown,
  type StoryboardCamera,
  type StoryboardPlan,
  type StoryboardShot,
  type StoryboardStyle,
} from './storyboard.ts'
import css from './storyboard-dialog.module.css'

interface StoryboardResult {
  index: number
  title: string
  images: GeneratedImage[]
  error?: string
}

function dataUrl(image: GeneratedImage): string {
  return `data:${image.mime};base64,${image.b64}`
}

export function StoryboardDialog({ request, api, onClose }: {
  request: Omit<GenerateRequest, 'prompt'>
  api: ImageGenApi
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [plan, setPlan] = useState<StoryboardPlan | null>(null)
  const [shots, setShots] = useState<StoryboardShot[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [style, setStyle] = useState<StoryboardStyle>('cinematic')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [results, setResults] = useState<StoryboardResult[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const close = (): void => { if (!busy) onClose() }

  const split = (): void => {
    setError('')
    const next = parseStoryboard(text, style)
    if (next.shots.length === 0) {
      setError(tt('storyboard.parseFailed'))
      return
    }
    setPlan(next)
    setShots(next.shots)
    setSelected(new Set(next.shots.map((_, index) => index)))
    setResults([])
    setProgress({ done: 0, total: 0 })
  }

  const upload = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return
    try {
      const content = await file.text()
      setText(content.slice(0, STORYBOARD_TEXT_LIMIT))
      setError('')
    } catch (caught) {
      setError(tt('storyboard.error', { error: errorMessage(caught) }))
    } finally {
      if (fileInput.current !== null) fileInput.current.value = ''
    }
  }

  const toggle = (index: number): void => {
    setSelected(current => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const updateShot = (index: number, patch: Partial<Omit<StoryboardShot, 'duration' | 'camera'>> & { duration?: number | string; camera?: string }): void => {
    if (plan === null) return
    setShots(current => current.map((shot, item) => {
      if (item !== index) return shot
      const merged: StoryboardShot = {
        ...shot,
        ...patch,
        title: (patch.title ?? shot.title).slice(0, 80),
        description: (patch.description ?? shot.description).slice(0, 800),
        camera: normalizeStoryboardCamera(patch.camera ?? shot.camera),
        duration: normalizeStoryboardDuration(patch.duration ?? shot.duration),
      }
      if (patch.prompt !== undefined) return { ...merged, prompt: patch.prompt.slice(0, 1200) }
      return refreshStoryboardPrompt(plan.title, merged, style, index, current.length)
    }))
  }

  const changeStyle = (next: StoryboardStyle): void => {
    const normalized = normalizeStoryboardStyle(next)
    setStyle(normalized)
    if (plan === null) return
    setShots(current => rebuildStoryboardPrompts(plan.title, current, normalized))
  }

  const totalDuration = shots.reduce((sum, shot) => sum + normalizeStoryboardDuration(shot.duration), 0)

  const generate = async (): Promise<void> => {
    const indexes = [...selected].sort((left, right) => left - right)
    if (indexes.length === 0) {
      setError(tt('storyboard.selectAtLeastOne'))
      return
    }
    setBusy(true)
    setError('')
    setResults([])
    setProgress({ done: 0, total: indexes.length })
    const nextResults: StoryboardResult[] = []
    for (const [step, index] of indexes.entries()) {
      const shot = shots[index]
      if (shot === undefined) continue
      try {
        const generated = await api.generate({ ...request, prompt: shot.prompt, n: 1 })
        nextResults.push({ index, title: shot.title, images: generated.images })
      } catch (caught) {
        nextResults.push({ index, title: shot.title, images: [], error: errorMessage(caught) })
      }
      setResults([...nextResults])
      setProgress({ done: step + 1, total: indexes.length })
    }
    setBusy(false)
  }

  const downloadAll = (): void => {
    const files: { name: string; data: Uint8Array }[] = []
    for (const result of results) {
      const shot = shots[result.index]
      const base = shot === undefined ? `shot-${result.index + 1}` : storyboardFileBase(shot, result.index)
      for (const [imageIndex, image] of result.images.entries()) {
        files.push({ name: `images/${base}-${imageIndex + 1}.${imageExtension(image.mime)}`, data: bytesFromBase64(image.b64) })
      }
    }
    if (files.length === 0) return
    const markdown = storyboardMarkdown(plan?.title ?? '', shots)
    const json = storyboardExportJson(plan?.title ?? '', shots)
    files.push({ name: 'storyboard.md', data: new TextEncoder().encode(markdown) })
    files.push({ name: 'storyboard.json', data: new TextEncoder().encode(json) })
    const zip = createZipStore(files)
    downloadBlob(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), `dsh-imagegen-storyboard-${new Date().toISOString().slice(0, 10)}.zip`)
  }

  const shownResults = results.length > 0
  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className={css.form}>
        <h2 id={heading}>{tt('storyboard.title')}</h2>
        {plan === null ? (
          <>
            <p className={css.hint}>{tt('storyboard.hint', { max: MAX_STORYBOARD_SHOTS })}</p>
            <label className={css.field}>
              <span>{tt('storyboard.inputLabel')}</span>
              <textarea className={css.textarea} rows={10} value={text} onChange={event => { setText(event.target.value) }} placeholder={tt('storyboard.placeholder')} disabled={busy} />
            </label>
            <div className={css.inline}>
              <label className={css.field}>
                <span>{tt('storyboard.styleLabel')}</span>
                <select className={css.select} value={style} onChange={event => { changeStyle(event.target.value as StoryboardStyle) }} disabled={busy}>
                  {STORYBOARD_STYLES.map(item => <option key={item} value={item}>{tt(`storyboard.style.${item}`)}</option>)}
                </select>
              </label>
              <span className={css.counter}>{tt('storyboard.charCount', { count: text.length, max: STORYBOARD_TEXT_LIMIT })}</span>
              <button type="button" onClick={() => { fileInput.current?.click() }} disabled={busy}>{tt('storyboard.upload')}</button>
              <input ref={fileInput} className={css.fileInput} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={event => { void upload(event.target.files?.[0]) }} />
            </div>
            {text.length > STORYBOARD_TEXT_LIMIT ? <p className={css.error}>{tt('storyboard.overLimit', { max: STORYBOARD_TEXT_LIMIT })}</p> : null}
            {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
            <div className={css.footer}>
              <button type="button" onClick={close} disabled={busy}>{tt('storyboard.cancel')}</button>
              <button type="button" className={css.primary} onClick={split} disabled={busy || text.trim() === ''}>{tt('storyboard.parse')}</button>
            </div>
          </>
        ) : (
          <>
            <p className={css.hint}>{tt('storyboard.summary', { count: shots.length, duration: totalDuration, title: plan.title })}</p>
            {plan.truncated ? <p className={css.warning}>{tt('storyboard.truncated', { max: MAX_STORYBOARD_SHOTS })}</p> : null}
            <label className={css.field}>
              <span>{tt('storyboard.styleLabel')}</span>
              <select className={css.select} value={style} onChange={event => { changeStyle(event.target.value as StoryboardStyle) }} disabled={busy}>
                {STORYBOARD_STYLES.map(item => <option key={item} value={item}>{tt(`storyboard.style.${item}`)}</option>)}
              </select>
            </label>
            <div className={css.shots}>
              {shots.map((shot, index) => (
                <section key={`${index}-${shot.title}`} className={css.shotCard} data-storyboard-shot={index}>
                  <label className={css.check}>
                    <input type="checkbox" checked={selected.has(index)} onChange={() => { toggle(index) }} disabled={busy} />
                    <strong>{tt('storyboard.shotLabel', { index: index + 1 })}</strong>
                  </label>
                  <div className={css.inline}>
                    <label className={css.field}>
                      <span>{tt('storyboard.shotTitle')}</span>
                      <input className={css.input} value={shot.title} maxLength={80} onChange={event => { updateShot(index, { title: event.target.value }) }} disabled={busy} />
                    </label>
                    <label className={`${css.field} ${css.narrow}`}>
                      <span>{tt('storyboard.duration')}</span>
                      <input className={css.input} type="number" min={1} max={30} value={shot.duration} onChange={event => { updateShot(index, { duration: event.target.value }) }} disabled={busy} />
                    </label>
                    <label className={css.field}>
                      <span>{tt('storyboard.camera')}</span>
                      <select className={css.select} value={shot.camera} onChange={event => { updateShot(index, { camera: event.target.value as StoryboardCamera }) }} disabled={busy}>
                        {STORYBOARD_CAMERAS.map(item => <option key={item} value={item}>{tt(`storyboard.camera.${item}`)}</option>)}
                      </select>
                    </label>
                  </div>
                  <label className={css.field}>
                    <span>{tt('storyboard.shotDescription')}</span>
                    <textarea className={css.textarea} rows={2} value={shot.description} onChange={event => { updateShot(index, { description: event.target.value }) }} disabled={busy} />
                  </label>
                  <label className={css.field}>
                    <span>{tt('storyboard.promptLabel')}</span>
                    <textarea className={css.textarea} rows={3} value={shot.prompt} onChange={event => { updateShot(index, { prompt: event.target.value }) }} disabled={busy} />
                  </label>
                </section>
              ))}
            </div>
            {shownResults ? (
              <section className={css.results} aria-label={tt('storyboard.results')}>
                <div className={css.resultsHead}>
                  <h3>{tt('storyboard.results')}</h3>
                  {results.some(result => result.images.length > 0) ? <button type="button" onClick={downloadAll} disabled={busy}>{tt('storyboard.downloadAll')}</button> : null}
                </div>
                {results.map(result => (
                  <div key={`${result.index}-${result.title}`} className={css.resultGroup}>
                    <strong>{tt('storyboard.shotLabel', { index: result.index + 1 })} · {result.title}</strong>
                    {result.error !== undefined ? <p className={css.error}>{tt('storyboard.shotFailed', { error: result.error })}</p> : null}
                    {result.images.length > 0 ? (
                      <div className={css.images}>
                        {result.images.map((image, imageIndex) => (
                          <figure key={imageIndex} className={css.imageCard}>
                            <img src={dataUrl(image)} alt={`${result.title} ${imageIndex + 1}`} />
                            <figcaption>
                              <button type="button" onClick={() => { downloadImage(image, `${result.title.replace(/[\\/:*?"<>|]+/g, '-')}-${imageIndex + 1}.${imageExtension(image.mime)}`) }}>{tt('storyboard.download')}</button>
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </section>
            ) : null}
            {busy ? <p className={css.message} role="status">{tt('storyboard.progress', { done: progress.done, total: progress.total })}</p> : null}
            {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
            <div className={css.footer}>
              <button type="button" onClick={() => { setPlan(null); setError('') }} disabled={busy}>{tt('storyboard.back')}</button>
              <button type="button" onClick={close} disabled={busy}>{tt('storyboard.cancel')}</button>
              <button type="button" className={css.primary} onClick={() => { void generate() }} disabled={busy || selected.size === 0}>{busy ? tt('storyboard.generating') : tt('storyboard.generate')}</button>
            </div>
          </>
        )}
      </div>
    </dialog>,
    document.body,
  )
}
