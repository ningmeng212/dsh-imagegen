import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import type { ImageRecipe } from '../protocol.ts'
import { tt, errorMessage } from './helpers.ts'
import type { ImageGenKey } from './locales.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import { loadBrandKits, saveBrandKits, type BrandKit } from './brand-kit.ts'
import { loadCharacterCards, saveCharacterCards } from './character-card.ts'
import { planShareBundleImport } from './share-bundle.ts'
import {
  SHARE_TEMPLATE_CATEGORIES,
  SHARE_TEMPLATE_PACKS,
  filterShareTemplatePacks,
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
  return tt(pack.titleKey as ImageGenKey)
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
  const heading = useId()
  const language = useImageGenLanguageTick()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ShareTemplateFilter>('all')
  const [busyId, setBusyId] = useState<string | null>(null)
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

        {error === '' ? null : <p className={css.error} role="alert">{error}</p>}

        {packs.length === 0
          ? <p className={css.empty}>{tt('shareMarket.empty')}</p>
          : (
            <div className={css.grid}>
              {packs.map(pack => {
                const summary = templatePackSummary(pack)
                const names = packResourceNames(pack)
                const busy = busyId !== null
                const applying = busyId === pack.id
                return (
                  <article key={pack.id} className={css.card} data-template-id={pack.id}>
                    <div className={css.banner} style={{ background: pack.accent }}>
                      <span className={css.badge}>{categoryLabel(pack.category)}</span>
                    </div>
                    <div className={css.cardBody}>
                      <strong className={css.cardTitle}>{packTitle(pack)}</strong>
                      <p className={css.cardDesc}>{tt(pack.descriptionKey as ImageGenKey)}</p>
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
