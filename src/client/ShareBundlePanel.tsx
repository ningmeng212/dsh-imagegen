import { useEffect, useRef, useState } from 'react'
import type { ImageGenApi } from './api.ts'
import { errorMessage, tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import { PLUGIN_VERSION } from '../protocol.ts'
import { downloadBlob } from './result-board.ts'
import { loadBrandKits, mergeBrandKits, saveBrandKits } from './brand-kit.ts'
import { loadCharacterCards, saveCharacterCards } from './character-card.ts'
import {
  SHARE_BUNDLE_MAX_CHARS,
  buildShareBundle,
  mergeSharedCharacters,
  parseShareBundle,
  planRecipeImport,
  shareBundleToJson,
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

/** Settings-side export/import for recipes, brand kits and character cards. */
export function ShareBundlePanel({ api }: ShareBundlePanelProps): React.JSX.Element {
  useImageGenLanguageTick()
  const [recipeCount, setRecipeCount] = useState(0)
  const [kitCount, setKitCount] = useState(0)
  const [cardCount, setCardCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const loadLocalCounts = (): void => {
    setKitCount(loadBrandKits(window.localStorage).length)
    setCardCount(loadCharacterCards(window.localStorage).length)
  }

  const refreshCounts = async (): Promise<void> => {
    try {
      const recipes = await api.recipes()
      setRecipeCount(recipes.length)
      loadLocalCounts()
    } catch (caught) {
      setError(tt('shareBundle.loadFailed', { error: errorMessage(caught) }))
    }
  }

  useEffect(() => {
    void refreshCounts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const exportBundle = async (): Promise<void> => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const recipes = await api.recipes()
      const brandKits = loadBrandKits(window.localStorage)
      const characterCards = loadCharacterCards(window.localStorage)
      if (recipes.length + brandKits.length + characterCards.length === 0) {
        setError(tt('shareBundle.exportEmpty'))
        return
      }
      const bundle = buildShareBundle({ recipes, brandKits, characterCards, pluginVersion: PLUGIN_VERSION })
      const json = shareBundleToJson(bundle)
      downloadBlob(new Blob([json], { type: 'application/json' }), shareBundleFilename())
      setNotice(tt('shareBundle.exported', { recipes: bundle.recipes.length, kits: bundle.brandKits.length, cards: bundle.characterCards.length }))
    } catch (caught) {
      setError(tt('shareBundle.exportFailed', { error: errorMessage(caught) }))
    } finally {
      setBusy(false)
    }
  }

  const importFile = async (file: File): Promise<void> => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (file.size > SHARE_BUNDLE_MAX_CHARS) throw new Error(tt('shareBundle.tooLarge'))
      const parsed = parseShareBundle(await file.text())
      const recipes = await api.recipes()
      const plan = planRecipeImport(recipes, parsed.bundle.recipes)
      if (!window.confirm(tt('shareBundle.confirmImport', {
        recipes: parsed.bundle.recipes.length,
        kits: parsed.bundle.brandKits.length,
        cards: parsed.bundle.characterCards.length,
      }))) return
      for (const update of plan.updates) await api.recipeSave(update)
      for (const create of plan.creates) await api.recipeSave(create)
      const mergedKits = mergeBrandKits(loadBrandKits(window.localStorage), parsed.bundle.brandKits)
      const savedKits = saveBrandKits(window.localStorage, mergedKits)
      const mergedCards = mergeSharedCharacters(loadCharacterCards(window.localStorage), parsed.bundle.characterCards)
      const cardsSaved = saveCharacterCards(window.localStorage, mergedCards)
      if (!cardsSaved) throw new Error(tt('shareBundle.saveCharacterCardsFailed'))
      const skipped = parsed.skipped.recipes + parsed.skipped.brandKits + parsed.skipped.characterCards + plan.invalid + plan.overLimit
      setRecipeCount(recipes.length + plan.creates.length)
      setKitCount(savedKits.length)
      setCardCount(mergedCards.length)
      setNotice(tt('shareBundle.imported', {
        created: plan.creates.length,
        updated: plan.updates.length,
        kits: parsed.bundle.brandKits.length,
        cards: parsed.bundle.characterCards.length,
        duplicates: plan.duplicates,
        skipped,
      }))
    } catch (caught) {
      setError(tt('shareBundle.importFailed', { error: errorMessage(caught) }))
      await refreshCounts()
    } finally {
      setBusy(false)
    }
  }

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
      <p className={css.counts}>{tt('shareBundle.counts', { recipes: recipeCount, kits: kitCount, cards: cardCount })}</p>
      <p className={css.hint}>{tt('shareBundle.privacy')}</p>
      {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
      {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}
    </section>
  )
}
