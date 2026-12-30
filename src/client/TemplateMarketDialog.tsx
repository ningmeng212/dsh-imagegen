import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import { PLUGIN_VERSION, type ImageRecipe } from '../protocol.ts'
import { tt, errorMessage } from './helpers.ts'
import type { ImageGenKey } from './locales.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import { loadBrandKits, saveBrandKits, type BrandKit } from './brand-kit.ts'
import { loadCharacterCards, saveCharacterCards } from './character-card.ts'
import { downloadBlob } from './result-board.ts'
import {
  SHARE_BUNDLE_URL_MAX_CHARS,
  ShareBundleError,
  buildShareBundle,
  fetchShareBundleFromUrl,
  parseShareBundle,
  planShareBundleImport,
  shareBundleToJson,
} from './share-bundle.ts'
import {
  SHARE_TEMPLATE_CATEGORIES,
  SHARE_TEMPLATE_PACKS,
  filterShareTemplatePacks,
  shareTemplatePackDescription,
  shareTemplatePackTitle,
  templatePackFromBundle,
  templatePackSummary,
  type ShareTemplateFilter,
  type ShareTemplatePack,
} from './share-template-market.ts'
import css from './template-market-dialog.module.css'

interface TemplateMarketDialogProps {
  api: Pick<ImageGenApi, 'recipes' | 'recipeSave'>
  /** Receive the primary recipe, its matching brand kit (if any), and a notice. */
  onApply: (recipe: ImageRecipe, kit: BrandKit | undefined, notice: string) => void
  onClose: () => void
}

function categoryLabel(filter: ShareTemplateFilter): string {
  return filter === 'all' ? tt('shareMarket.all') : tt(`shareMarket.category.${filter}` as ImageGenKey)
}

function packTitle(pack: ShareTemplatePack): string {
  return shareTemplatePackTitle(pack, key => tt(key as ImageGenKey))
}

function packDescription(pack: ShareTemplatePack): string {
  return shareTemplatePackDescription(pack, key => tt(key as ImageGenKey))
}

function bundleErrorMessage(caught: unknown): string {
  if (caught instanceof ShareBundleError) {
    if (caught.code === 'checksum-mismatch' || caught.code === 'checksum-missing') return tt('shareBundle.checksumFailed')
    if (caught.code === 'invalid-json' || caught.code === 'invalid-bundle') return tt('shareBundle.invalidFile')
    if (caught.code === 'url-invalid') return tt('shareBundle.urlInvalid')
    if (caught.code === 'url-http' || caught.code === 'url-fetch' || caught.code === 'url-timeout') return tt('shareBundle.urlFailed', { error: caught.message })
    if (caught.code === 'too-large') return tt('shareBundle.tooLarge')
  }
  return errorMessage(caught)
}

function packResourceNames(pack: ShareTemplatePack): string[] {
  return [
    ...pack.bundle.recipes.map(recipe => recipe.name),
    ...pack.bundle.brandKits.map(kit => kit.name),
    ...pack.bundle.characterCards.map(card => card.name),
  ]
}

/** Browser-local template market. Applying a pack stores its resources through
 *  the same host recipe API and local brand/character storage as a normal
 *  share-bundle import, then applies its primary recipe to the studio. */
export function TemplateMarketDialog({ api, onApply, onClose }: TemplateMarketDialogProps): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const heading = useId()
  const language = useImageGenLanguageTick()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ShareTemplateFilter>('all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const packs = useMemo(() => {
    void language
    return filterShareTemplatePacks(SHARE_TEMPLATE_PACKS, query, filter, key => tt(key as ImageGenKey))
  }, [query, filter, language])

  const applyPack = async (pack: ShareTemplatePack): Promise<void> => {
    if (busyId !== null) return
    setBusyId(pack.id)
    setError('')
    setNotice('')
    try {
      const existing = {
        recipes: await api.recipes(),
        brandKits: loadBrandKits(window.localStorage),
        characterCards: loadCharacterCards(window.localStorage),
      }
      const plan = planShareBundleImport(existing, pack.bundle, 'skip')
      let recipes = existing.recipes
      for (const update of plan.recipes.updates) recipes = (await api.recipeSave(update)).recipes
      for (const create of plan.recipes.creates) recipes = (await api.recipeSave(create)).recipes
      saveBrandKits(window.localStorage, plan.brandKits.merged)
      if (!saveCharacterCards(window.localStorage, plan.characterCards.merged)) {
        throw new Error(tt('shareBundle.saveCharacterCardsFailed'))
      }
      const primaryTemplate = pack.bundle.recipes.find(recipe => recipe.name === pack.primaryRecipeName)
      const existingPrimary = primaryTemplate?.id === undefined
        ? undefined
        : existing.recipes.find(recipe => recipe.id === primaryTemplate.id)
      const primary = (existingPrimary === undefined ? undefined : recipes.find(recipe => recipe.id === existingPrimary.id))
        ?? recipes.find(recipe => recipe.name === pack.primaryRecipeName)
        ?? (primaryTemplate?.id === undefined ? undefined : recipes.find(recipe => recipe.id === primaryTemplate.id))
        ?? recipes.find(recipe => pack.bundle.recipes.some(item => item.name === recipe.name))
      if (primary === undefined) throw new Error(tt('shareMarket.primaryMissing'))
      const kitTemplate = pack.bundle.brandKits[0]
      const kit = kitTemplate === undefined
        ? undefined
        : plan.brandKits.merged.find(item => item.id === kitTemplate.id) ?? kitTemplate
      const created = plan.recipes.creates.length + plan.brandKits.additions + plan.characterCards.additions
      const updated = plan.recipes.updates.length + plan.brandKits.updates + plan.characterCards.updates
      const notice = tt('shareMarket.applied', {
        name: packTitle(pack),
        recipe: primary.name,
        created,
        updated,
      })
      onApply(primary, kit, notice)
      onClose()
    } catch (caught) {
      setError(tt('shareMarket.applyFailed', { error: errorMessage(caught) }))
    } finally {
      setBusyId(null)
    }
  }

  const applyBundleText = async (text: string, title?: string): Promise<void> => {
    const parsed = parseShareBundle(text)
    const pack = templatePackFromBundle(parsed.bundle, title === undefined || title.trim() === '' ? {} : { title })
    if (pack === undefined) throw new Error(tt('shareMarket.importNoRecipe'))
    await applyPack(pack)
  }

  const importFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined || busyId !== null || importing) return
    setImporting(true)
    setError('')
    setNotice('')
    try {
      await applyBundleText(await file.text(), file.name.replace(/\.json$/i, ''))
    } catch (caught) {
      setError(tt('shareMarket.importFailed', { error: bundleErrorMessage(caught) }))
    } finally {
      setImporting(false)
    }
  }

  const importFromUrl = async (): Promise<void> => {
    if (busyId !== null || importing) return
    setImporting(true)
    setError('')
    setNotice('')
    try {
      const text = await fetchShareBundleFromUrl(url.trim(), { maxChars: SHARE_BUNDLE_URL_MAX_CHARS })
      await applyBundleText(text)
    } catch (caught) {
      setError(tt('shareMarket.importFailed', { error: bundleErrorMessage(caught) }))
    } finally {
      setImporting(false)
    }
  }

  const exportLocalBundle = async (): Promise<void> => {
    if (busyId !== null || importing) return
    setImporting(true)
    setError('')
    setNotice('')
    try {
      const recipes = await api.recipes()
      const brandKits = loadBrandKits(window.localStorage)
      const characterCards = loadCharacterCards(window.localStorage)
      if (recipes.length === 0 && brandKits.length === 0 && characterCards.length === 0) {
        setError(tt('shareMarket.exportEmpty'))
        return
      }
      const bundle = buildShareBundle({ recipes, brandKits, characterCards, pluginVersion: PLUGIN_VERSION })
      downloadBlob(new Blob([shareBundleToJson(bundle)], { type: 'application/json' }), `dsh-imagegen-template-${bundle.checksum.slice(0, 8)}.json`)
      setNotice(tt('shareMarket.exported', { recipes: recipes.length, kits: brandKits.length, cards: characterCards.length }))
    } catch (caught) {
      setError(tt('shareMarket.exportFailed', { error: errorMessage(caught) }))
    } finally {
      setImporting(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.content}>
        <div className={css.top}>
          <div>
            <h2 id={heading}>{tt('shareMarket.title')}</h2>
            <p className={css.hint}>{tt('shareMarket.hint')}</p>
          </div>
          <button type="button" className={css.close} aria-label={tt('preview.close')} onClick={onClose}><X size={20} /></button>
        </div>

        <div className={css.searchRow}>
          <input
            type="search"
            className={css.input}
            value={query}
            placeholder={tt('shareMarket.search')}
            aria-label={tt('shareMarket.search')}
            onChange={event => { setQuery(event.target.value) }}
          />
        </div>
        <div className={css.categories} role="group" aria-label={tt('shareMarket.categories')}>
          {(['all', ...SHARE_TEMPLATE_CATEGORIES] as const).map(item => (
            <button
              key={item}
              type="button"
              className={`${css.category} ${filter === item ? css.categoryActive : ''}`}
              aria-pressed={filter === item}
              onClick={() => { setFilter(item) }}>
              {categoryLabel(item)}
            </button>
          ))}
        </div>
        <div className={css.tools}>
          <button type="button" className={css.secondary} disabled={busyId !== null || importing} onClick={() => { fileInput.current?.click() }}>
            {tt('shareMarket.importPack')}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              void importFile(file)
            }}
          />
          <button type="button" className={css.secondary} disabled={busyId !== null || importing} onClick={() => { void exportLocalBundle() }}>
            {tt('shareMarket.exportPack')}
          </button>
        </div>
        <div className={css.importRow}>
          <input
            type="url"
            className={css.input}
            value={url}
            placeholder={tt('shareMarket.urlPlaceholder')}
            aria-label={tt('shareMarket.urlPlaceholder')}
            disabled={busyId !== null || importing}
            onChange={event => { setUrl(event.target.value) }}
          />
          <button type="button" className={css.secondary} disabled={busyId !== null || importing || url.trim() === ''} onClick={() => { void importFromUrl() }}>
            {tt('shareMarket.importUrl')}
          </button>
        </div>

        {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
        {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}

        {packs.length === 0
          ? <p className={css.empty}>{tt('shareMarket.empty')}</p>
          : (
            <div className={css.grid}>
              {packs.map(pack => {
                const summary = templatePackSummary(pack)
                const names = packResourceNames(pack)
                const busy = busyId !== null || importing
                const applying = busyId === pack.id
                return (
                  <article key={pack.id} className={css.card} data-template-id={pack.id}>
                    <div className={css.banner} style={{ background: pack.accent }}>
                      <span className={css.badge}>{categoryLabel(pack.category)}</span>
                    </div>
                    <div className={css.cardBody}>
                      <strong className={css.cardTitle}>{packTitle(pack)}</strong>
                      <p className={css.cardDesc}>{packDescription(pack)}</p>
                      <p className={css.meta}>
                        {tt('shareMarket.includes', {
                          recipes: summary.recipes,
                          kits: summary.kits,
                          cards: summary.cards,
                        })}
                      </p>
                      <p className={css.names} title={names.join(' · ')}>{names.join(' · ')}</p>
                      <p className={css.cardHint}>{tt('shareMarket.conflictHint')}</p>
                      <button
                        type="button"
                        className={css.primary}
                        disabled={busy}
                        onClick={() => { void applyPack(pack) }}>
                        {applying ? tt('shareMarket.applying') : tt('shareMarket.apply')}
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}

        <div className={css.actions}>
          <button type="button" className={css.secondary} disabled={busyId !== null} onClick={onClose}>{tt('preview.close')}</button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
