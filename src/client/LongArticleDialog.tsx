import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage, tt } from './helpers.ts'
import type { GenerateRequest, GeneratedImage } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import { createZipStore } from '../zip-store.ts'
import { bytesFromBase64, downloadBlob, downloadImage, imageExtension } from './result-board.ts'
import {
  MAX_ARTICLE_CHARS,
  MAX_ARTICLE_SECTIONS,
  planArticle,
  type ArticlePlan,
  type ArticleSection,
} from './long-article.ts'
import css from './long-article-dialog.module.css'

interface SectionResult {
  title: string
  prompt: string
  images: GeneratedImage[]
  error?: string
}

function dataUrl(image: GeneratedImage): string {
  return `data:${image.mime};base64,${image.b64}`
}

export function LongArticleDialog({ request, api, onClose }: {
  request: Omit<GenerateRequest, 'prompt'>
  api: ImageGenApi
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [plan, setPlan] = useState<ArticlePlan | null>(null)
  const [sections, setSections] = useState<ArticleSection[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [results, setResults] = useState<SectionResult[]>([])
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
    const next = planArticle(text)
    if (next.sections.length === 0) {
      setError(tt('longArticle.parseFailed'))
      return
    }
    setPlan(next)
    setSections(next.sections)
    setSelected(new Set(next.sections.map((_, index) => index)))
    setResults([])
    setProgress({ done: 0, total: 0 })
  }

  const upload = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return
    try {
      const content = await file.text()
      setText(content.slice(0, MAX_ARTICLE_CHARS))
      setError('')
    } catch (caught) {
      setError(tt('longArticle.error', { error: errorMessage(caught) }))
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

  const updatePrompt = (index: number, value: string): void => {
    setSections(current => current.map((section, item) => item === index ? { ...section, prompt: value } : section))
  }

  const generate = async (): Promise<void> => {
    const indexes = [...selected].sort((left, right) => left - right)
    if (indexes.length === 0) {
      setError(tt('longArticle.selectAtLeastOne'))
      return
    }
    setBusy(true)
    setError('')
    setResults([])
    setProgress({ done: 0, total: indexes.length })
    const nextResults: SectionResult[] = []
    for (const [step, index] of indexes.entries()) {
      const section = sections[index]
      if (section === undefined) continue
      try {
        const generated = await api.generate({ ...request, mode: 'text', prompt: section.prompt, n: 1 })
        nextResults.push({ title: section.title, prompt: section.prompt, images: generated.images })
      } catch (caught) {
        nextResults.push({ title: section.title, prompt: section.prompt, images: [], error: errorMessage(caught) })
      }
      setResults([...nextResults])
      setProgress({ done: step + 1, total: indexes.length })
    }
    setBusy(false)
  }

  const downloadAll = (): void => {
    const files: { name: string; data: Uint8Array }[] = []
    let ordinal = 0
    for (const result of results) {
      for (const [imageIndex, image] of result.images.entries()) {
        ordinal += 1
        files.push({ name: `images/${String(ordinal).padStart(3, '0')}-${imageIndex + 1}.${imageExtension(image.mime)}`, data: bytesFromBase64(image.b64) })
      }
    }
    if (files.length === 0) return
    const zip = createZipStore(files)
    downloadBlob(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), `dsh-imagegen-article-${new Date().toISOString().slice(0, 10)}.zip`)
  }

  const shownResults = results.length > 0
  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading} onCancel={event => { event.preventDefault(); close() }} onClose={() => { if (!busy) onClose() }}>
      <div className={css.form}>
        <h2 id={heading}>{tt('longArticle.title')}</h2>
        {plan === null ? (
          <>
            <p className={css.hint}>{tt('longArticle.hint', { max: MAX_ARTICLE_SECTIONS })}</p>
            <label className={css.field}>
              <span>{tt('longArticle.inputLabel')}</span>
              <textarea className={css.textarea} rows={11} value={text} onChange={event => { setText(event.target.value) }} placeholder={tt('longArticle.placeholder')} disabled={busy} />
            </label>
            <div className={css.row}>
              <span className={css.counter}>{tt('longArticle.charCount', { count: text.length, max: MAX_ARTICLE_CHARS })}</span>
              <button type="button" onClick={() => { fileInput.current?.click() }} disabled={busy}>{tt('longArticle.upload')}</button>
              <input ref={fileInput} className={css.fileInput} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={event => { void upload(event.target.files?.[0]) }} />
            </div>
            {text.length > MAX_ARTICLE_CHARS ? <p className={css.error}>{tt('longArticle.overLimit', { max: MAX_ARTICLE_CHARS })}</p> : null}
            {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
            <div className={css.footer}>
              <button type="button" onClick={close} disabled={busy}>{tt('longArticle.cancel')}</button>
              <button type="button" className={css.primary} onClick={split} disabled={busy || text.trim() === ''}>{tt('longArticle.parse')}</button>
            </div>
          </>
        ) : (
          <>
            <p className={css.hint}>{tt('longArticle.summary', { count: sections.length, title: plan.title })}</p>
            {plan.truncated ? <p className={css.warning}>{tt('longArticle.truncated', { max: MAX_ARTICLE_SECTIONS })}</p> : null}
            <div className={css.sections}>
              {sections.map((section, index) => (
                <section key={`${section.title}-${index}`} className={css.sectionCard}>
                  <label className={css.check}>
                    <input type="checkbox" checked={selected.has(index)} onChange={() => { toggle(index) }} disabled={busy} />
                    <strong>{index + 1}. {section.title}</strong>
                  </label>
                  <p className={css.body}>{section.body}</p>
                  <label className={css.field}>
                    <span>{tt('longArticle.promptLabel')}</span>
                    <textarea className={css.textarea} rows={3} value={section.prompt} onChange={event => { updatePrompt(index, event.target.value) }} disabled={busy} />
                  </label>
                </section>
              ))}
            </div>
            {shownResults ? (
              <section className={css.results} aria-label={tt('longArticle.results')}>
                <div className={css.resultsHead}>
                  <h3>{tt('longArticle.results')}</h3>
                  {results.some(result => result.images.length > 0) ? <button type="button" onClick={downloadAll} disabled={busy}>{tt('longArticle.downloadAll')}</button> : null}
                </div>
                {results.map((result, index) => (
                  <div key={`${result.title}-${index}`} className={css.resultGroup}>
                    <strong>{result.title}</strong>
                    {result.error !== undefined ? <p className={css.error}>{tt('longArticle.sectionFailed', { error: result.error })}</p> : null}
                    {result.images.length > 0 ? (
                      <div className={css.images}>
                        {result.images.map((image, imageIndex) => (
                          <figure key={imageIndex} className={css.imageCard}>
                            <img src={dataUrl(image)} alt={`${result.title} ${imageIndex + 1}`} />
                            <figcaption>
                              <button type="button" onClick={() => { downloadImage(image, `${result.title.replace(/[\\/:*?"<>|]+/g, '-')}-${imageIndex + 1}.${imageExtension(image.mime)}`) }}>{tt('longArticle.download')}</button>
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </section>
            ) : null}
            {busy ? <p className={css.message} role="status">{tt('longArticle.progress', { done: progress.done, total: progress.total })}</p> : null}
            {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
            <div className={css.footer}>
              <button type="button" onClick={() => { setPlan(null); setError('') }} disabled={busy}>{tt('longArticle.back')}</button>
              <button type="button" onClick={close} disabled={busy}>{tt('longArticle.cancel')}</button>
              <button type="button" className={css.primary} onClick={() => { void generate() }} disabled={busy || selected.size === 0}>{busy ? tt('longArticle.generating') : tt('longArticle.generate')}</button>
            </div>
          </>
        )}
      </div>
    </dialog>,
    document.body,
  )
}
