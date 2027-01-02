import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage, tt } from './helpers.ts'
import type { GenerateRequest, GeneratedImage } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import { createZipStore } from '../zip-store.ts'
import { bytesFromBase64, downloadBlob, downloadImage, imageExtension } from './result-board.ts'
import {
  CHARACTER_SHEET_TEXT_LIMIT,
  CHARACTER_SHEET_VIEWS,
  STORYBOARD_STYLES,
  buildCharacterBible,
  buildCharacterSheetPlan,
  buildCharacterViewPrompt,
  characterSheetExportJson,
  characterSheetFileBase,
  characterSheetMarkdown,
  emptyCharacterProfile,
  isCharacterProfileReady,
  normalizeCharacterProfile,
  type CharacterProfile,
  type CharacterSheetView,
} from './character-sheet.ts'
import type { StoryboardStyle } from './storyboard.ts'
import css from './character-sheet-dialog.module.css'

interface ViewResult {
  view: CharacterSheetView
  images: GeneratedImage[]
  error?: string
}

function dataUrl(image: GeneratedImage): string {
  return `data:${image.mime};base64,${image.b64}`
}

export function CharacterSheetDialog({ request, api, onSaveImage, onClose }: {
  request: Omit<GenerateRequest, 'prompt'>
  api: ImageGenApi
  onSaveImage?: (image: GeneratedImage, prompt: string) => Promise<void> | void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [profile, setProfile] = useState<CharacterProfile>(() => emptyCharacterProfile())
  const [prompts, setPrompts] = useState<Record<CharacterSheetView, string>>(() => ({ portrait: '', fullBody: '', expressions: '', scene: '' }))
  const [selected, setSelected] = useState<Set<CharacterSheetView>>(new Set(CHARACTER_SHEET_VIEWS))
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [results, setResults] = useState<ViewResult[]>([])
  const [saved, setSaved] = useState<string>('')
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const close = (): void => { if (!busy) onClose() }

  const editProfile = (patch: Partial<CharacterProfile>): void => {
    setProfile(current => normalizeCharacterProfile({ ...current, ...patch }))
  }

  const refreshPrompts = (nextProfile: CharacterProfile): void => {
    const plan = buildCharacterSheetPlan(nextProfile)
    setPrompts(plan.views)
  }

  const applyProfile = (patch: Partial<CharacterProfile>, smart = false): void => {
    setProfile(current => {
      const next = normalizeCharacterProfile({ ...current, ...patch })
      if (smart) refreshPrompts(next)
      return next
    })
  }

  const changeStyle = (style: StoryboardStyle): void => { applyProfile({ style }, true) }

  const regeneratePrompt = (view: CharacterSheetView): void => {
    setPrompts(current => ({ ...current, [view]: buildCharacterViewPrompt(profile, view) }))
  }

  const toggleView = (view: CharacterSheetView): void => {
    setSelected(current => {
      const next = new Set(current)
      if (next.has(view)) next.delete(view)
      else next.add(view)
      return next
    })
  }

  const ready = isCharacterProfileReady(profile)
  const bible = buildCharacterBible(profile)

  const generate = async (): Promise<void> => {
    if (!ready) {
      setError(tt('characterSheet.needName'))
      return
    }
    const views = CHARACTER_SHEET_VIEWS.filter(view => selected.has(view))
    if (views.length === 0) {
      setError(tt('characterSheet.selectAtLeastOne'))
      return
    }
    setBusy(true)
    setError('')
    setSaved('')
    const nextResults: ViewResult[] = []
    setProgress({ done: 0, total: views.length })
    for (const [step, view] of views.entries()) {
      const prompt = prompts[view].trim() !== '' ? prompts[view].trim() : buildCharacterViewPrompt(profile, view)
      try {
        const generated = await api.generate({ ...request, prompt, n: 1 })
        nextResults.push({ view, images: generated.images })
      } catch (caught) {
        nextResults.push({ view, images: [], error: errorMessage(caught) })
      }
      setResults([...nextResults])
      setProgress({ done: step + 1, total: views.length })
    }
    setBusy(false)
  }

  const saveToGallery = async (result: ViewResult, image: GeneratedImage): Promise<void> => {
    if (onSaveImage === undefined) return
    try {
      await onSaveImage(image, prompts[result.view])
      setSaved(tt('characterSheet.saved'))
    } catch (caught) {
      setError(tt('characterSheet.saveFailed', { error: errorMessage(caught) }))
    }
  }

  const downloadOne = (result: ViewResult, image: GeneratedImage, imageIndex: number): void => {
    downloadImage(image, `${characterSheetFileBase(profile.name)}-${result.view}-${imageIndex + 1}.${imageExtension(image.mime)}`)
  }

  const downloadAll = (): void => {
    const files: { name: string; data: Uint8Array }[] = []
    const base = characterSheetFileBase(profile.name)
    for (const result of results) {
      for (const [imageIndex, image] of result.images.entries()) {
        files.push({ name: `images/${base}-${result.view}-${imageIndex + 1}.${imageExtension(image.mime)}`, data: bytesFromBase64(image.b64) })
      }
    }
    if (files.length === 0) return
    files.push({ name: 'character.md', data: new TextEncoder().encode(characterSheetMarkdown(profile)) })
    files.push({ name: 'character.json', data: new TextEncoder().encode(characterSheetExportJson(profile)) })
    const zip = createZipStore(files)
    downloadBlob(new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }), `dsh-imagegen-character-${base}.zip`)
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading} data-character-sheet-dialog=""
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className={css.form}>
        <div className={css.row}>
          <h2 id={heading}>{tt('characterSheet.title')}</h2>
          <span className={css.counter}>{tt('characterSheet.charCount', { count: profile.appearance.length, max: CHARACTER_SHEET_TEXT_LIMIT })}</span>
        </div>
        <p className={css.hint}>{tt('characterSheet.hint')}</p>
        <div className={css.grid}>
          <label className={css.field}>
            <span>{tt('characterSheet.name')}</span>
            <input className={css.input} value={profile.name} maxLength={40} onChange={event => { editProfile({ name: event.target.value }) }} disabled={busy} />
          </label>
          <label className={css.field}>
            <span>{tt('characterSheet.style')}</span>
            <select className={css.select} value={profile.style} onChange={event => { changeStyle(event.target.value as StoryboardStyle) }} disabled={busy}>
              {STORYBOARD_STYLES.map(item => <option key={item} value={item}>{tt(`storyboard.style.${item}`)}</option>)}
            </select>
          </label>
          <label className={css.field}>
            <span>{tt('characterSheet.gender')}</span>
            <input className={css.input} value={profile.gender} maxLength={20} onChange={event => { editProfile({ gender: event.target.value }) }} disabled={busy} />
          </label>
          <label className={css.field}>
            <span>{tt('characterSheet.age')}</span>
            <input className={css.input} value={profile.age} maxLength={20} onChange={event => { editProfile({ age: event.target.value }) }} disabled={busy} />
          </label>
          <label className={`${css.field} ${css.fieldWide}`}>
            <span>{tt('characterSheet.appearance')}</span>
            <textarea className={css.textarea} rows={2} value={profile.appearance} maxLength={CHARACTER_SHEET_TEXT_LIMIT} onChange={event => { editProfile({ appearance: event.target.value }) }} disabled={busy} />
          </label>
          <label className={`${css.field} ${css.fieldWide}`}>
            <span>{tt('characterSheet.outfit')}</span>
            <textarea className={css.textarea} rows={2} value={profile.outfit} maxLength={CHARACTER_SHEET_TEXT_LIMIT} onChange={event => { editProfile({ outfit: event.target.value }) }} disabled={busy} />
          </label>
          <label className={`${css.field} ${css.fieldWide}`}>
            <span>{tt('characterSheet.personality')}</span>
            <textarea className={css.textarea} rows={2} value={profile.personality} maxLength={CHARACTER_SHEET_TEXT_LIMIT} onChange={event => { editProfile({ personality: event.target.value }) }} disabled={busy} />
          </label>
          <label className={`${css.field} ${css.fieldWide}`}>
            <span>{tt('characterSheet.world')}</span>
            <textarea className={css.textarea} rows={2} value={profile.world} maxLength={CHARACTER_SHEET_TEXT_LIMIT} onChange={event => { editProfile({ world: event.target.value }) }} disabled={busy} />
          </label>
          <label className={`${css.field} ${css.fieldWide}`}>
            <span>{tt('characterSheet.extras')}</span>
            <textarea className={css.textarea} rows={2} value={profile.extras} maxLength={CHARACTER_SHEET_TEXT_LIMIT} onChange={event => { editProfile({ extras: event.target.value }) }} disabled={busy} />
          </label>
        </div>
        <div className={css.row}>
          <button type="button" onClick={() => { setProfile(current => { const next = { ...current }; refreshPrompts(next); return next }) }} disabled={busy}>{tt('characterSheet.buildPrompts')}</button>
        </div>
        <pre className={css.bible} data-character-sheet-bible="">{bible}</pre>
        <div className={css.views}>
          {CHARACTER_SHEET_VIEWS.map(view => (
            <section key={view} className={css.viewCard} data-character-sheet-view={view}>
              <label className={css.check}>
                <input type="checkbox" checked={selected.has(view)} onChange={() => { toggleView(view) }} disabled={busy} />
                <strong>{tt(`characterSheet.view.${view}`)}</strong>
              </label>
              <label className={css.field}>
                <span>{tt('characterSheet.promptLabel')}</span>
                <textarea className={css.textarea} rows={3} value={prompts[view]} placeholder={buildCharacterViewPrompt(profile, view)} onChange={event => { setPrompts(current => ({ ...current, [view]: event.target.value })) }} disabled={busy} />
              </label>
              <div className={css.row}>
                <button type="button" onClick={() => { regeneratePrompt(view) }} disabled={busy || !ready}>{tt('characterSheet.regeneratePrompt')}</button>
              </div>
            </section>
          ))}
        </div>
        {results.length > 0 ? (
          <section className={css.views} aria-label={tt('characterSheet.results')}>
            <div className={css.row}>
              <h3>{tt('characterSheet.results')}</h3>
              {results.some(result => result.images.length > 0) ? <button type="button" onClick={downloadAll} disabled={busy}>{tt('characterSheet.downloadAll')}</button> : null}
            </div>
            {results.map(result => (
              <div key={result.view} className={css.viewCard} data-character-sheet-result={result.view}>
                <strong>{tt(`characterSheet.view.${result.view}`)}</strong>
                {result.error !== undefined ? <p className={css.error}>{tt('characterSheet.failed', { error: result.error })}</p> : null}
                {result.images.length > 0 ? (
                  <div className={css.images}>
                    {result.images.map((image, imageIndex) => (
                      <figure key={imageIndex} className={css.imageCard}>
                        <img src={dataUrl(image)} alt={`${profile.name} ${result.view} ${imageIndex + 1}`} />
                        <figcaption>
                          <button type="button" onClick={() => { downloadOne(result, image, imageIndex) }}>{tt('characterSheet.download')}</button>
                          {onSaveImage !== undefined ? <button type="button" onClick={() => { void saveToGallery(result, image) }} disabled={busy}>{tt('characterSheet.saveToGallery')}</button> : null}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </section>
        ) : null}
        {busy ? <p className={css.message} role="status">{tt('characterSheet.progress', { done: progress.done, total: progress.total })}</p> : null}
        {saved !== '' ? <p className={css.message} role="status">{saved}</p> : null}
        {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
        <div className={css.footer}>
          <button type="button" onClick={close} disabled={busy}>{tt('characterSheet.cancel')}</button>
          <button type="button" className={css.primary} onClick={() => { void generate() }} disabled={busy || !ready}>{busy ? tt('characterSheet.generating') : tt('characterSheet.generate')}</button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
