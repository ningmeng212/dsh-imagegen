import { useEffect, useMemo, useRef, useState } from 'react'
import type { ImageGenApi } from './api.ts'
import { errorMessage, tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import { PLUGIN_VERSION, type ImageRecipe } from '../protocol.ts'
import { downloadBlob } from './result-board.ts'
import { loadBrandKits, saveBrandKits } from './brand-kit.ts'
import { loadCharacterCards, saveCharacterCards, type CharacterCard } from './character-card.ts'
import { loadComfyWorkflowLibrary, saveComfyWorkflowLibrary } from './comfy-workflow-library.ts'
import {
  SHARE_BUNDLE_LIMITS,
  SHARE_BUNDLE_MAX_CHARS,
  SHARE_BUNDLE_URL_MAX_CHARS,
  ShareBundleError,
  buildShareBundle,
  fetchShareBundleFromUrl,
  parseShareBundle,
  planShareBundleImport,
  shareBundleToJson,
  type ShareBundleConflictStrategy,
  type ShareBundleExisting,
  type ShareBundleParseResult,
} from './share-bundle.ts'
import css from './share-bundle-panel.module.css'

interface ShareBundlePanelProps {
  api: Pick<ImageGenApi, 'recipes' | 'recipeSave'>
}

function shareBundleFilename(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `dsh-imagegen-share-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => { resolve(image) }
    image.onerror = () => { reject(new Error('thumbnail image failed to load')) }
    image.src = source
  })
}

/** Use the first usable reference image as a compact preview for the bundle. */
async function createBundleThumbnail(recipes: ImageRecipe[], cards: CharacterCard[]): Promise<string | undefined> {
  const sources: string[] = []
  for (const recipe of recipes) {
    for (const reference of recipe.references) sources.push(reference.dataUrl)
  }
  for (const card of cards) {
    for (const reference of card.references) sources.push(reference.dataUrl)
  }
  for (const source of sources.slice(0, 4)) {
    try {
      const image = await loadImage(source)
      const width = image.naturalWidth || image.width
      const height = image.naturalHeight || image.height
      if (width <= 0 || height <= 0) continue
      const scale = Math.min(1, 320 / Math.max(width, height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const context = canvas.getContext('2d')
      if (context === null) continue
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', 0.78)
      if (data.length <= SHARE_BUNDLE_LIMITS.thumbnailChars) return data
    } catch {
      // A broken reference should not stop the remaining references from trying.
    }
  }
  return undefined
}

function bundleErrorMessage(caught: unknown): string {
  if (caught instanceof ShareBundleError) {
    if (caught.code === 'checksum-mismatch' || caught.code === 'checksum-missing') {
      return tt('shareBundle.checksumFailed')
    }
    if (caught.code === 'invalid-json' || caught.code === 'invalid-bundle') {
      return tt('shareBundle.invalidFile')
    }
    if (caught.code === 'url-invalid') return tt('shareBundle.urlInvalid')
    if (caught.code === 'url-http' || caught.code === 'url-fetch' || caught.code === 'url-timeout') {
      return tt('shareBundle.urlFailed', { error: caught.message })
    }
    if (caught.code === 'too-large') return tt('shareBundle.tooLarge')
  }
  return errorMessage(caught)
}

/** Settings-side export/import for recipes, brand kits and character cards. */
export function ShareBundlePanel({ api }: ShareBundlePanelProps): React.JSX.Element {
  useImageGenLanguageTick()
  const [recipeCount, setRecipeCount] = useState(0)
  const [kitCount, setKitCount] = useState(0)
  const [cardCount, setCardCount] = useState(0)
  const [workflowCount, setWorkflowCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [url, setUrl] = useState('')
  const [preview, setPreview] = useState<ShareBundleParseResult | null>(null)
  const [existing, setExisting] = useState<ShareBundleExisting | null>(null)
  const [strategy, setStrategy] = useState<ShareBundleConflictStrategy>('overwrite')
  const fileInput = useRef<HTMLInputElement>(null)

  const loadExisting = async (): Promise<ShareBundleExisting> => {
    const recipes = await api.recipes()
    return {
      recipes,
      brandKits: loadBrandKits(window.localStorage),
      characterCards: loadCharacterCards(window.localStorage),
      comfyWorkflows: loadComfyWorkflowLibrary(window.localStorage),
    }
  }

  const refreshCounts = async (): Promise<void> => {
    try {
      const local = await loadExisting()
      setRecipeCount(local.recipes.length)
      setKitCount(local.brandKits.length)
      setCardCount(local.characterCards.length)
      setWorkflowCount(local.comfyWorkflows.length)
    } catch (caught) {
      setError(tt('shareBundle.loadFailed', { error: errorMessage(caught) }))
    }
  }

  useEffect(() => {
    void refreshCounts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const beginPreview = async (text: string): Promise<void> => {
    const parsed = parseShareBundle(text)
    const local = await loadExisting()
    setExisting(local)
    setPreview(parsed)
    setError('')
    setNotice('')
  }

  const previewPlan = useMemo(() => (
    preview !== null && existing !== null
      ? planShareBundleImport(existing, preview.bundle, strategy)
      : null
  ), [preview, existing, strategy])

  const exportBundle = async (): Promise<void> => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const local = await loadExisting()
      if (local.recipes.length + local.brandKits.length + local.characterCards.length + local.comfyWorkflows.length === 0) {
        setError(tt('shareBundle.exportEmpty'))
        return
      }
      const thumbnail = await createBundleThumbnail(local.recipes, local.characterCards)
      const bundle = buildShareBundle({
        recipes: local.recipes,
        brandKits: local.brandKits,
        characterCards: local.characterCards,
        comfyWorkflows: local.comfyWorkflows,
        pluginVersion: PLUGIN_VERSION,
        thumbnail,
      })
      const json = shareBundleToJson(bundle)
      downloadBlob(new Blob([json], { type: 'application/json' }), shareBundleFilename())
      setNotice(tt('shareBundle.exported', { recipes: bundle.recipes.length, kits: bundle.brandKits.length, cards: bundle.characterCards.length, workflows: bundle.comfyWorkflows.length }))
    } catch (caught) {
      setError(bundleErrorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  const importFile = async (file: File): Promise<void> => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (file.size > SHARE_BUNDLE_MAX_CHARS) throw new ShareBundleError('too-large', 'share bundle file is too large')
      await beginPreview(await file.text())
    } catch (caught) {
      setError(tt('shareBundle.importFailed', { error: bundleErrorMessage(caught) }))
    } finally {
      setBusy(false)
    }
  }

  const importUrl = async (): Promise<void> => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const text = await fetchShareBundleFromUrl(url, { maxChars: SHARE_BUNDLE_URL_MAX_CHARS })
      await beginPreview(text)
    } catch (caught) {
      setError(tt('shareBundle.importFailed', { error: bundleErrorMessage(caught) }))
    } finally {
      setBusy(false)
    }
  }

  const cancelPreview = (): void => {
    setPreview(null)
    setExisting(null)
    setError('')
  }

  const applyPreview = async (): Promise<void> => {
    if (preview === null || previewPlan === null) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      for (const update of previewPlan.recipes.updates) await api.recipeSave(update)
      for (const create of previewPlan.recipes.creates) await api.recipeSave(create)
      saveBrandKits(window.localStorage, previewPlan.brandKits.merged)
      if (!saveCharacterCards(window.localStorage, previewPlan.characterCards.merged)) {
        throw new Error(tt('shareBundle.saveCharacterCardsFailed'))
      }
      saveComfyWorkflowLibrary(window.localStorage, previewPlan.comfyWorkflows.merged)
      const skippedConflicts = previewPlan.recipes.skippedConflicts + previewPlan.brandKits.skipped + previewPlan.characterCards.skipped + previewPlan.comfyWorkflows.skipped
      const overLimit = previewPlan.recipes.overLimit + previewPlan.brandKits.overLimit + previewPlan.characterCards.overLimit + previewPlan.comfyWorkflows.overLimit
      const skipped = preview.skipped.recipes + preview.skipped.brandKits + preview.skipped.characterCards + preview.skipped.comfyWorkflows + previewPlan.recipes.invalid + overLimit
      const created = previewPlan.recipes.creates.length + previewPlan.brandKits.additions + previewPlan.characterCards.additions + previewPlan.comfyWorkflows.additions
      const updated = previewPlan.recipes.updates.length + previewPlan.brandKits.updates + previewPlan.characterCards.updates + previewPlan.comfyWorkflows.updates
      await refreshCounts()
      setNotice(tt('shareBundle.imported', {
        created,
        updated,
        skippedConflicts,
        duplicates: previewPlan.recipes.duplicates,
        skipped,
      }))
      setPreview(null)
      setExisting(null)
    } catch (caught) {
      setError(tt('shareBundle.importFailed', { error: errorMessage(caught) }))
      await refreshCounts()
    } finally {
      setBusy(false)
    }
  }

  const previewConflicts = previewPlan === null ? 0 : (
    previewPlan.recipes.conflicts + previewPlan.brandKits.conflicts + previewPlan.characterCards.conflicts + previewPlan.comfyWorkflows.conflicts
  )
  const previewSkipped = preview === null || previewPlan === null ? 0 : (
    preview.skipped.recipes + preview.skipped.brandKits + preview.skipped.characterCards + preview.skipped.comfyWorkflows
    + previewPlan.recipes.invalid
    + previewPlan.recipes.overLimit + previewPlan.brandKits.overLimit + previewPlan.characterCards.overLimit + previewPlan.comfyWorkflows.overLimit
  )
  const previewDuplicates = previewPlan?.recipes.duplicates ?? 0
  const previewDate = preview === null ? '' : new Date(preview.bundle.exportedAt).toLocaleString()
  const previewPlugin = preview?.bundle.pluginVersion === undefined || preview.bundle.pluginVersion === ''
    ? ''
    : tt('shareBundle.pluginVersion', { version: preview.bundle.pluginVersion })

  return (
    <section className={css.panel} aria-label={tt('shareBundle.title')}>
      <header className={css.head}>
        <div>
          <strong className={css.title}>{tt('shareBundle.title')}</strong>
          <p className={css.hint}>{tt('shareBundle.hint')}</p>
        </div>
        <div className={css.headActions}>
          <button type="button" className={css.button} disabled={busy} onClick={() => { void exportBundle() }}>
            {tt('shareBundle.export')}
          </button>
          <button type="button" className={css.button} disabled={busy} onClick={() => { fileInput.current?.click() }}>
            {tt('shareBundle.import')}
          </button>
        </div>
      </header>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        className={css.hiddenFile}
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file !== undefined) void importFile(file)
        }}
      />
      <p className={css.counts}>{tt('shareBundle.counts', { recipes: recipeCount, kits: kitCount, cards: cardCount, workflows: workflowCount })}</p>
      <div className={css.urlRow}>
        <input
          className={css.urlInput}
          type="url"
          value={url}
          placeholder={tt('shareBundle.urlPlaceholder')}
          disabled={busy}
          onChange={event => { setUrl(event.target.value) }}
        />
        <button type="button" className={css.button} disabled={busy || url.trim() === ''} onClick={() => { void importUrl() }}>
          {tt('shareBundle.fetchUrl')}
        </button>
      </div>
      {preview === null || previewPlan === null ? null : (
        <div className={css.preview}>
          <div className={css.previewHead}>
            {preview.bundle.thumbnail === undefined ? null : (
              <img className={css.thumbnail} src={preview.bundle.thumbnail} alt="" />
            )}
            <div className={css.previewBody}>
              <strong className={css.previewTitle}>{tt('shareBundle.previewTitle')}</strong>
              <p className={css.previewMeta}>
                {tt('shareBundle.previewCounts', {
                  recipes: preview.bundle.recipes.length,
                  kits: preview.bundle.brandKits.length,
                  cards: preview.bundle.characterCards.length,
                  workflows: preview.bundle.comfyWorkflows.length,
                })}
              </p>
              <p className={css.previewMeta}>
                {tt('shareBundle.previewMeta', { date: previewDate, plugin: previewPlugin })}
              </p>
              <p className={css.previewMeta}>
                {preview.migratedFrom === undefined ? tt('shareBundle.checksumVerified') : tt('shareBundle.migrated')}
              </p>
              <p className={css.previewMeta}>
                {tt('shareBundle.conflicts', {
                  conflicts: previewConflicts,
                  duplicates: previewDuplicates,
                  skipped: previewSkipped,
                })}
              </p>
            </div>
          </div>
          <label className={css.strategyRow}>
            <span className={css.strategyLabel}>{tt('shareBundle.strategy')}</span>
            <select
              className={css.select}
              value={strategy}
              disabled={busy}
              onChange={event => { setStrategy(event.target.value as ShareBundleConflictStrategy) }}
            >
              <option value="overwrite">{tt('shareBundle.strategyOverwrite')}</option>
              <option value="skip">{tt('shareBundle.strategySkip')}</option>
              <option value="duplicate">{tt('shareBundle.strategyDuplicate')}</option>
            </select>
          </label>
          <p className={css.hint}>{tt('shareBundle.strategyHint')}</p>
          <div className={css.previewActions}>
            <button type="button" className={css.primaryButton} disabled={busy} onClick={() => { void applyPreview() }}>
              {tt('shareBundle.confirmImport')}
            </button>
            <button type="button" className={css.button} disabled={busy} onClick={cancelPreview}>
              {tt('shareBundle.cancel')}
            </button>
          </div>
        </div>
      )}
      <p className={css.hint}>{tt('shareBundle.privacy')}</p>
      {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
      {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}
    </section>
  )
}
