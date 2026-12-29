import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage, tt } from './helpers.ts'
import type { GenerateRequest, GeneratedImage } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import {
  DEFAULT_WATERMARK_OPTIONS,
  WATERMARK_POSITIONS,
  addWatermarkToImage,
  normalizeWatermarkOptions,
  type WatermarkPosition,
} from './brand-watermark.ts'
import { removeBackgroundFromSrc } from './background-removal.ts'
import { downloadImage } from './result-board.ts'
import {
  createPipelineRecipe,
  imageDataUrl,
  loadPipelineRecipes,
  removePipelineRecipe,
  runPipelineRecipe,
  savePipelineRecipes,
  upsertPipelineRecipe,
  type PipelineRecipe,
  type PipelineStep,
} from './pipeline.ts'
import css from './pipeline-dialog.module.css'

const POSITION_KEYS: Record<WatermarkPosition, Parameters<typeof tt>[0]> = {
  'top-left': 'watermark.position.topLeft',
  'top-right': 'watermark.position.topRight',
  'bottom-left': 'watermark.position.bottomLeft',
  'bottom-right': 'watermark.position.bottomRight',
  center: 'watermark.position.center',
  tile: 'watermark.position.tile',
}

function stepLabel(step: PipelineStep): string {
  return step.kind === 'remove-background' ? tt('pipeline.removeBackground') : `${tt('pipeline.watermark')} · ${step.options.text}`
}

export function PipelineDialog({ prompt, request, api, onClose }: {
  prompt: string
  request: Omit<GenerateRequest, 'prompt'>
  api: ImageGenApi
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [recipes, setRecipes] = useState<PipelineRecipe[]>(() => loadPipelineRecipes())
  const [name, setName] = useState('')
  const [draftPrompt, setDraftPrompt] = useState(prompt)
  const [removeBg, setRemoveBg] = useState(false)
  const [useWatermark, setUseWatermark] = useState(false)
  const [watermarkText, setWatermarkText] = useState('')
  const [position, setPosition] = useState<WatermarkPosition>(DEFAULT_WATERMARK_OPTIONS.position)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [results, setResults] = useState<{ recipe: PipelineRecipe; images: GeneratedImage[]; skippedBackground: number } | null>(null)

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const close = (): void => { if (busyId === null) onClose() }

  const save = (): void => {
    setError('')
    setMessage('')
    try {
      const steps: PipelineStep[] = []
      if (removeBg) steps.push({ kind: 'remove-background' })
      if (useWatermark) {
        const options = normalizeWatermarkOptions({
          ...DEFAULT_WATERMARK_OPTIONS,
          text: watermarkText,
          position,
        })
        if (options.text !== '') steps.push({ kind: 'watermark', options })
      }
      const recipe = createPipelineRecipe(name, { ...request, mode: 'text', prompt: draftPrompt }, steps)
      const next = upsertPipelineRecipe(recipes, recipe)
      setRecipes(savePipelineRecipes(next))
      setName('')
      setMessage(tt('pipeline.saved'))
    } catch (caught) {
      setError(errorMessage(caught))
    }
  }

  const run = async (recipe: PipelineRecipe): Promise<void> => {
    if (busyId !== null) return
    setBusyId(recipe.id)
    setError('')
    setMessage('')
    try {
      const outcome = await runPipelineRecipe(recipe, {
        generate: next => api.generate(next),
        removeBackground: async src => (await removeBackgroundFromSrc(src))?.image,
        watermark: (src, options) => addWatermarkToImage(src, options),
      })
      setResults({ recipe, images: outcome.images, skippedBackground: outcome.skippedBackground })
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusyId(null)
    }
  }

  const remove = (id: string): void => {
    const next = removePipelineRecipe(recipes, id)
    setRecipes(savePipelineRecipes(next))
    if (results?.recipe.id === id) setResults(null)
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); close() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className={css.form}>
        <h2 id={heading}>{tt('pipeline.title')}</h2>
        <p className={css.hint}>{tt('pipeline.hint')}</p>
        <section className={css.card}>
          <h3>{tt('pipeline.current')}</h3>
          <label className={css.field}>
            <span>{tt('pipeline.name')}</span>
            <input className={css.input} value={name} maxLength={80} placeholder={tt('pipeline.namePlaceholder')}
              onChange={event => { setName(event.target.value); setMessage('') }} />
          </label>
          <label className={css.field}>
            <span>{tt('pipeline.prompt')}</span>
            <textarea className={css.textarea} value={draftPrompt} rows={3} placeholder={tt('pipeline.promptPlaceholder')}
              onChange={event => { setDraftPrompt(event.target.value); setMessage('') }} />
          </label>
          <p className={css.hint}>{tt('pipeline.currentHint')}</p>
          <fieldset className={css.steps}>
            <legend>{tt('pipeline.steps')}</legend>
            <label className={css.check}>
              <input type="checkbox" checked={removeBg} onChange={event => { setRemoveBg(event.target.checked) }} />
              <span>{tt('pipeline.removeBackground')}</span>
            </label>
            <label className={css.check}>
              <input type="checkbox" checked={useWatermark} onChange={event => { setUseWatermark(event.target.checked) }} />
              <span>{tt('pipeline.watermark')}</span>
            </label>
            {useWatermark ? (
              <div className={css.watermarkFields}>
                <label className={css.field}>
                  <span>{tt('pipeline.watermarkText')}</span>
                  <input className={css.input} value={watermarkText} maxLength={80} placeholder={tt('pipeline.watermarkPlaceholder')}
                    onChange={event => { setWatermarkText(event.target.value) }} />
                </label>
                <label className={css.field}>
                  <span>{tt('pipeline.position')}</span>
                  <select className={css.input} value={position} onChange={event => { setPosition(event.target.value as WatermarkPosition) }}>
                    {WATERMARK_POSITIONS.map(item => <option key={item} value={item}>{tt(POSITION_KEYS[item])}</option>)}
                  </select>
                </label>
              </div>
            ) : null}
          </fieldset>
          <div className={css.row}>
            <button type="button" className={css.primary} disabled={busyId !== null || name.trim() === '' || draftPrompt.trim() === ''} onClick={save}>
              {tt('pipeline.save')}
            </button>
            {message !== '' ? <span className={css.message} role="status">{message}</span> : null}
          </div>
        </section>

        <section className={css.card}>
          <h3>{tt('pipeline.savedList')}</h3>
          {recipes.length === 0 ? <p className={css.hint}>{tt('pipeline.empty')}</p> : (
            <ul className={css.recipes}>
              {recipes.map(recipe => (
                <li key={recipe.id} className={css.recipe}>
                  <div className={css.recipeMain}>
                    <strong>{recipe.name}</strong>
                    <small>{recipe.request.model} · {recipe.request.size} · {recipe.request.n}</small>
                    <p>{recipe.request.prompt}</p>
                    <small>{recipe.steps.length === 0 ? tt('pipeline.stepsNone') : recipe.steps.map(stepLabel).join(' → ')}</small>
                  </div>
                  <div className={css.recipeActions}>
                    <button type="button" className={css.primary} disabled={busyId !== null} onClick={() => { void run(recipe) }}>
                      {busyId === recipe.id ? tt('pipeline.running') : tt('pipeline.run')}
                    </button>
                    <button type="button" disabled={busyId !== null} onClick={() => { remove(recipe.id) }}>{tt('pipeline.delete')}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {error !== '' ? <p className={css.error} role="alert">{error}</p> : null}
        {results !== null ? (
          <section className={css.card}>
            <h3>{tt('pipeline.result')} · {results.recipe.name}</h3>
            {results.skippedBackground > 0 ? <p className={css.hint}>{tt('pipeline.skippedBg', { n: results.skippedBackground })}</p> : null}
            <div className={css.results}>
              {results.images.map((image, index) => (
                <figure key={index} className={css.result}>
                  <img src={imageDataUrl(image)} alt="" />
                  <figcaption>
                    <button type="button" onClick={() => { downloadImage(image, `${results.recipe.name}-${index + 1}`) }}>
                      {tt('pipeline.download')}
                    </button>
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        ) : null}

        <footer className={css.footer}>
          <button type="button" disabled={busyId !== null} onClick={close}>{tt('pipeline.close')}</button>
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
