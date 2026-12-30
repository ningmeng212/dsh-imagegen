import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookMarked, Download, Trash2, Upload, X } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import { tt, errorMessage } from './helpers.ts'
import type { ImageRecipe, ImageRecipeInput } from '../protocol.ts'
import { parseRecipeFile, toRecipeFile } from '../recipe.ts'
import { downloadBlob } from './result-board.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './recipe-dialog.module.css'

interface RecipeDialogProps {
  open: boolean
  api: ImageGenApi
  /** Current studio state, saved as a recipe when the user clicks save. */
  draft: ImageRecipeInput
  onApply: (recipe: ImageRecipe) => void
  /** Open the curated template market from the recipe library. */
  onOpenMarket?: () => void
  /** Number of subscribed template packs with a cached update. */
  marketUpdateCount?: number
  onClose: () => void
}

function safeFileStem(name: string): string {
  const stem = name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 60)
  return stem === '' ? 'recipe' : stem
}

export function RecipeDialog(props: RecipeDialogProps) {
  useImageGenLanguageTick()
  const dialog = useRef<HTMLDialogElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const heading = useId()
  const { open } = props
  const [recipes, setRecipes] = useState<ImageRecipe[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    const element = dialog.current
    if (!open || element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    setStatus(null)
    void props.api.recipes()
      .then(next => { if (!cancelled) setRecipes(next) })
      .catch(caught => { if (!cancelled) setError(errorMessage(caught)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, props.api])

  const draft = props.draft
  const effectiveName = useMemo(() => {
    const typed = name.trim()
    if (typed !== '') return typed
    return draft.prompt.trim().slice(0, 24) || tt('recipes.untitled')
  }, [name, draft.prompt])

  if (!open) return null

  const saveCurrent = async (): Promise<void> => {
    if (busy) return
    if (draft.prompt.trim() === '') {
      setError(tt('recipes.promptRequired'))
      return
    }
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const result = await props.api.recipeSave({ ...draft, id: undefined, name: effectiveName })
      setRecipes(result.recipes)
      setStatus(tt('recipes.saved'))
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  const importFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined || busy) return
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      const parsed = parseRecipeFile(await file.text())
      const result = await props.api.recipeSave(parsed)
      setRecipes(result.recipes)
      setStatus(tt('recipes.imported'))
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
      if (fileInput.current !== null) fileInput.current.value = ''
    }
  }

  const exportRecipe = (recipe: ImageRecipe): void => {
    const text = JSON.stringify(toRecipeFile(recipe), null, 2)
    downloadBlob(new Blob([text], { type: 'application/json' }), `dsh-imagegen-recipe-${safeFileStem(recipe.name)}.json`)
  }

  const removeRecipe = async (recipe: ImageRecipe): Promise<void> => {
    if (busy) return
    const ok = typeof window.confirm === 'function' ? window.confirm(tt('recipes.removeConfirm', { name: recipe.name })) : true
    if (!ok) return
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      setRecipes(await props.api.recipeRemove(recipe.id))
      setStatus(tt('recipes.removed'))
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={event => { event.preventDefault(); props.onClose() }}
      onClick={event => { if (event.target === event.currentTarget) props.onClose() }}>
      <div className={css.content}>
        <div className={css.top}>
          <div>
            <h2 id={heading}>{tt('recipes.title')}</h2>
            <p className={css.hint}>{tt('recipes.hint')}</p>
          </div>
          <div className={css.topActions}>
            {props.onOpenMarket === undefined ? null : (
              <button type="button" className={css.secondary} onClick={() => { props.onClose(); props.onOpenMarket?.() }}>
                {tt('shareMarket.title')}{props.marketUpdateCount !== undefined && props.marketUpdateCount > 0 ? ` (${props.marketUpdateCount})` : ''}
              </button>
            )}
            <button type="button" className={css.close} aria-label={tt('preview.close')} onClick={props.onClose}><X size={20} /></button>
          </div>
        </div>

        <section className={css.section}>
          <h3>{tt('recipes.saveCurrent')}</h3>
          <div className={css.saveRow}>
            <input
              type="text"
              className={css.input}
              value={name}
              maxLength={80}
              placeholder={effectiveName}
              aria-label={tt('recipes.name')}
              onChange={event => { setName(event.target.value) }}
            />
            <button type="button" className={css.primary} disabled={busy || draft.prompt.trim() === ''} onClick={() => { void saveCurrent() }}>
              <BookMarked size={15} aria-hidden="true" />{tt('recipes.save')}
            </button>
          </div>
          <p className={css.meta}>{tt('recipes.saveMeta', { mode: draft.mode === 'edit' ? tt('mode.edit') : tt('mode.text'), refs: draft.references?.length ?? 0 })}</p>
          <div className={css.importRow}>
            <button type="button" className={css.secondary} disabled={busy} onClick={() => { fileInput.current?.click() }}>
              <Upload size={15} aria-hidden="true" />{tt('recipes.import')}
            </button>
            <input ref={fileInput} type="file" accept="application/json,.json" hidden
              onChange={event => { void importFile(event.target.files?.[0]) }} />
            <span className={css.hint}>{tt('recipes.importHint')}</span>
          </div>
        </section>

        {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
        {status !== null ? <p className={css.status} role="status">{status}</p> : null}

        <section className={css.section}>
          <h3>{tt('recipes.saved')} <span className={css.count}>{recipes.length}</span></h3>
          {loading ? <p className={css.empty}>{tt('recipes.loading')}</p> : null}
          {!loading && recipes.length === 0 ? <p className={css.empty}>{tt('recipes.empty')}</p> : null}
          {recipes.length > 0 ? (
            <ul className={css.list}>
              {recipes.map(recipe => (
                <li key={recipe.id} className={css.row} data-recipe-id={recipe.id}>
                  <div className={css.rowMain}>
                    <span className={css.name}>{recipe.name}</span>
                    <span className={css.meta}>
                      {`${recipe.mode === 'edit' ? tt('mode.edit') : tt('mode.text')} · ${recipe.size} · ${recipe.quality} · ×${recipe.n}${recipe.references.length > 0 ? ` · ${tt('recipes.refCount', { count: recipe.references.length })}` : ''}`}
                    </span>
                    <p className={css.prompt}>{recipe.prompt}</p>
                  </div>
                  <div className={css.rowActions}>
                    <button type="button" className={css.apply} disabled={busy} onClick={() => { props.onApply(recipe); props.onClose() }}>{tt('recipes.apply')}</button>
                    <button type="button" className={css.iconButton} aria-label={tt('recipes.export')} title={tt('recipes.export')} onClick={() => { exportRecipe(recipe) }}><Download size={15} /></button>
                    <button type="button" className={css.iconButton} aria-label={tt('recipes.remove')} title={tt('recipes.remove')} disabled={busy} onClick={() => { void removeRecipe(recipe) }}><Trash2 size={15} /></button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <div className={css.actions}>
          <button type="button" className={css.secondary} onClick={props.onClose}>{tt('preview.close')}</button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
