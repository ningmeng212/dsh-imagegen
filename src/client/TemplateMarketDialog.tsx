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
import { loadComfyWorkflowLibrary, saveComfyWorkflowLibrary } from './comfy-workflow-library.ts'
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
import {
  TEMPLATE_SUBSCRIPTIONS_EVENT,
  TemplateSubscriptionError,
  cacheSubscriptionBundle,
  dispatchTemplateSubscriptionsChanged,
  getCachedSubscriptionBundle,
  loadTemplateSubscriptionAutoCheck,
  loadTemplateSubscriptionCache,
  loadTemplateSubscriptions,
  markSubscriptionImported,
  normalizeTemplateSubscriptionUrl,
  recordSubscriptionCheck,
  recordSubscriptionError,
  removeCachedSubscriptionBundle,
  removeTemplateSubscription,
  saveTemplateSubscriptionAutoCheck,
  saveTemplateSubscriptions,
  subscriptionChecksum,
  upsertTemplateSubscription,
  type TemplateSubscriptionAutoCheck,
  type TemplateSubscription,
} from './template-subscriptions.ts'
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
  if (caught instanceof TemplateSubscriptionError && caught.code === 'limit') return tt('shareMarket.subscriptionLimit')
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
    ...pack.bundle.comfyWorkflows.map(item => item.name),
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
  const [subscriptionBusy, setSubscriptionBusy] = useState<string | null>(null)
  const [subscriptions, setSubscriptions] = useState<TemplateSubscription[]>(() => loadTemplateSubscriptions(window.localStorage))
  const [subscriptionCache, setSubscriptionCache] = useState<Record<string, string>>(() => loadTemplateSubscriptionCache(window.localStorage))
  const [autoCheck, setAutoCheck] = useState<TemplateSubscriptionAutoCheck>(() => loadTemplateSubscriptionAutoCheck(window.localStorage))
  const busy = busyId !== null || importing || subscriptionBusy !== null

  const commitSubscriptions = (next: TemplateSubscription[]): void => {
    setSubscriptions(next)
    if (saveTemplateSubscriptions(window.localStorage, next)) dispatchTemplateSubscriptionsChanged()
  }

  const updateAutoCheck = (patch: Partial<TemplateSubscriptionAutoCheck>): void => {
    const next = { ...autoCheck, ...patch }
    setAutoCheck(next)
    saveTemplateSubscriptionAutoCheck(window.localStorage, next)
  }

  const cacheText = (id: string, text: string): void => {
    cacheSubscriptionBundle(window.localStorage, id, text)
    setSubscriptionCache(previous => ({ ...previous, [id]: text }))
  }

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  useEffect(() => {
    const sync = (): void => {
      setSubscriptions(loadTemplateSubscriptions(window.localStorage))
      setSubscriptionCache(loadTemplateSubscriptionCache(window.localStorage))
      setAutoCheck(loadTemplateSubscriptionAutoCheck(window.localStorage))
    }
    window.addEventListener(TEMPLATE_SUBSCRIPTIONS_EVENT, sync)
    return () => { window.removeEventListener(TEMPLATE_SUBSCRIPTIONS_EVENT, sync) }
  }, [])

  const packs = useMemo(() => {
    void language
    return filterShareTemplatePacks(SHARE_TEMPLATE_PACKS, query, filter, key => tt(key as ImageGenKey))
  }, [query, filter, language])

  const applyPack = async (pack: ShareTemplatePack): Promise<boolean> => {
    if (busy) return false
    setBusyId(pack.id)
    setError('')
    setNotice('')
    try {
      const existing = {
        recipes: await api.recipes(),
        brandKits: loadBrandKits(window.localStorage),
        characterCards: loadCharacterCards(window.localStorage),
        comfyWorkflows: loadComfyWorkflowLibrary(window.localStorage),
      }
      const plan = planShareBundleImport(existing, pack.bundle, 'skip')
      let recipes = existing.recipes
      for (const update of plan.recipes.updates) recipes = (await api.recipeSave(update)).recipes
      for (const create of plan.recipes.creates) recipes = (await api.recipeSave(create)).recipes
      saveBrandKits(window.localStorage, plan.brandKits.merged)
      if (!saveCharacterCards(window.localStorage, plan.characterCards.merged)) {
        throw new Error(tt('shareBundle.saveCharacterCardsFailed'))
      }
      saveComfyWorkflowLibrary(window.localStorage, plan.comfyWorkflows.merged)
      if (pack.primaryRecipeName === '') {
        const created = plan.recipes.creates.length + plan.brandKits.additions + plan.characterCards.additions + plan.comfyWorkflows.additions
        const updated = plan.recipes.updates.length + plan.brandKits.updates + plan.characterCards.updates + plan.comfyWorkflows.updates
        setNotice(tt('shareMarket.appliedWorkflows', { name: packTitle(pack), created, updated }))
        return true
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
      const created = plan.recipes.creates.length + plan.brandKits.additions + plan.characterCards.additions + plan.comfyWorkflows.additions
      const updated = plan.recipes.updates.length + plan.brandKits.updates + plan.characterCards.updates + plan.comfyWorkflows.updates
      const notice = tt('shareMarket.applied', {
        name: packTitle(pack),
        recipe: primary.name,
        created,
        updated,
      })
      onApply(primary, kit, notice)
      onClose()
      return true
    } catch (caught) {
      setError(tt('shareMarket.applyFailed', { error: errorMessage(caught) }))
      return false
    } finally {
      setBusyId(null)
    }
  }

  const applyBundleText = async (text: string, title?: string): Promise<{ checksum: string; applied: boolean }> => {
    const parsed = parseShareBundle(text)
    const pack = templatePackFromBundle(parsed.bundle, title === undefined || title.trim() === '' ? {} : { title })
    if (pack === undefined) throw new Error(tt('shareMarket.importNoRecipe'))
    const applied = await applyPack(pack)
    return { checksum: parsed.bundle.checksum, applied }
  }

  const importFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined || busy) return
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
    if (busy) return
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
    if (busy) return
    setImporting(true)
    setError('')
    setNotice('')
    try {
      const recipes = await api.recipes()
      const brandKits = loadBrandKits(window.localStorage)
      const characterCards = loadCharacterCards(window.localStorage)
      const comfyWorkflows = loadComfyWorkflowLibrary(window.localStorage)
      if (recipes.length === 0 && brandKits.length === 0 && characterCards.length === 0 && comfyWorkflows.length === 0) {
        setError(tt('shareMarket.exportEmpty'))
        return
      }
      const bundle = buildShareBundle({ recipes, brandKits, characterCards, comfyWorkflows, pluginVersion: PLUGIN_VERSION })
      downloadBlob(new Blob([shareBundleToJson(bundle)], { type: 'application/json' }), `dsh-imagegen-template-${bundle.checksum.slice(0, 8)}.json`)
      setNotice(tt('shareMarket.exported', { recipes: recipes.length, kits: brandKits.length, cards: characterCards.length, workflows: comfyWorkflows.length }))
    } catch (caught) {
      setError(tt('shareMarket.exportFailed', { error: errorMessage(caught) }))
    } finally {
      setImporting(false)
    }
  }

  const subscribeFromUrl = async (): Promise<void> => {
    if (busy) return
    setSubscriptionBusy('new')
    setError('')
    setNotice('')
    try {
      const normalized = normalizeTemplateSubscriptionUrl(url.trim())
      const upserted = upsertTemplateSubscription(subscriptions, normalized)
      const subscription = upserted.subscription
      try {
        const text = await fetchShareBundleFromUrl(normalized, { maxChars: SHARE_BUNDLE_URL_MAX_CHARS })
        const parsed = parseShareBundle(text)
        const checked = recordSubscriptionCheck(subscription, parsed.bundle.checksum)
        commitSubscriptions(upserted.subscriptions.map(item => item.id === subscription.id ? checked : item))
        cacheText(subscription.id, text)
        setNotice(tt('shareMarket.subscribed', {
          name: subscription.name,
          checksum: parsed.bundle.checksum.slice(0, 8),
        }))
      } catch (caught) {
        const failed = recordSubscriptionError(subscription, bundleErrorMessage(caught))
        commitSubscriptions(upserted.subscriptions.map(item => item.id === subscription.id ? failed : item))
        throw caught
      }
    } catch (caught) {
      setError(tt('shareMarket.subscribeFailed', { error: bundleErrorMessage(caught) }))
    } finally {
      setSubscriptionBusy(null)
    }
  }

  const checkSubscription = async (subscription: TemplateSubscription): Promise<void> => {
    if (busy) return
    setSubscriptionBusy(subscription.id)
    setError('')
    setNotice('')
    try {
      const text = await fetchShareBundleFromUrl(subscription.id, { maxChars: SHARE_BUNDLE_URL_MAX_CHARS })
      const parsed = parseShareBundle(text)
      cacheText(subscription.id, text)
      const checked = recordSubscriptionCheck(subscription, parsed.bundle.checksum)
      commitSubscriptions(subscriptions.map(item => item.id === subscription.id ? checked : item))
      setNotice(tt(checked.status === 'latest' ? 'shareMarket.subscriptionLatest' : 'shareMarket.subscriptionUpdate', {
        name: subscription.name,
        checksum: parsed.bundle.checksum.slice(0, 8),
      }))
    } catch (caught) {
      const failed = recordSubscriptionError(subscription, bundleErrorMessage(caught))
      commitSubscriptions(subscriptions.map(item => item.id === subscription.id ? failed : item))
      setError(tt('shareMarket.subscriptionCheckFailed', { error: bundleErrorMessage(caught) }))
    } finally {
      setSubscriptionBusy(null)
    }
  }

  const checkAllSubscriptions = async (): Promise<void> => {
    if (busy || subscriptions.length === 0) return
    setSubscriptionBusy('all')
    setError('')
    setNotice('')
    try {
      let current = subscriptions
      let checkedCount = 0
      let updateCount = 0
      let failureCount = 0
      for (const subscription of subscriptions) {
        try {
          const text = await fetchShareBundleFromUrl(subscription.id, { maxChars: SHARE_BUNDLE_URL_MAX_CHARS })
          const parsed = parseShareBundle(text)
          cacheText(subscription.id, text)
          const checked = recordSubscriptionCheck(subscription, parsed.bundle.checksum)
          current = current.map(item => item.id === subscription.id ? checked : item)
          checkedCount += 1
          if (checked.status === 'update') updateCount += 1
        } catch (caught) {
          const failed = recordSubscriptionError(subscription, bundleErrorMessage(caught))
          current = current.map(item => item.id === subscription.id ? failed : item)
          failureCount += 1
        }
      }
      commitSubscriptions(current)
      setNotice(tt('shareMarket.checkAllDone', {
        checked: checkedCount,
        updates: updateCount,
        failed: failureCount,
      }))
    } finally {
      setSubscriptionBusy(null)
    }
  }

  const applySubscription = async (subscription: TemplateSubscription): Promise<void> => {
    if (busy) return
    setSubscriptionBusy(subscription.id)
    setError('')
    setNotice('')
    try {
      let text = subscriptionCache[subscription.id] ?? getCachedSubscriptionBundle(window.localStorage, subscription.id)
      if (text === undefined) {
        text = await fetchShareBundleFromUrl(subscription.id, { maxChars: SHARE_BUNDLE_URL_MAX_CHARS })
        cacheText(subscription.id, text)
      }
      const result = await applyBundleText(text, subscription.name)
      if (result.applied) {
        const imported = markSubscriptionImported(subscription, result.checksum)
        commitSubscriptions(subscriptions.map(item => item.id === subscription.id ? imported : item))
      }
    } catch (caught) {
      setError(tt('shareMarket.applyFailed', { error: errorMessage(caught) }))
    } finally {
      setSubscriptionBusy(null)
    }
  }

  const removeSubscription = (subscription: TemplateSubscription): void => {
    if (busy) return
    commitSubscriptions(removeTemplateSubscription(subscriptions, subscription.id))
    removeCachedSubscriptionBundle(window.localStorage, subscription.id)
    setSubscriptionCache(previous => {
      const next = { ...previous }
      delete next[subscription.id]
      return next
    })
    setNotice(tt('shareMarket.subscriptionRemoved', { name: subscription.name }))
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
          <button type="button" className={css.secondary} disabled={busy} onClick={() => { fileInput.current?.click() }}>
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
          <button type="button" className={css.secondary} disabled={busy} onClick={() => { void exportLocalBundle() }}>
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
            disabled={busy}
            onChange={event => { setUrl(event.target.value) }}
          />
          <button type="button" className={css.secondary} disabled={busy || url.trim() === ''} onClick={() => { void importFromUrl() }}>
            {tt('shareMarket.importUrl')}
          </button>
          <button type="button" className={css.secondary} disabled={busy || url.trim() === ''} onClick={() => { void subscribeFromUrl() }}>
            {tt('shareMarket.subscribe')}
          </button>
        </div>

        <section className={css.subscriptions} aria-label={tt('shareMarket.subscriptions')}>
          <div className={css.subHead}>
            <strong>{tt('shareMarket.subscriptions')}</strong>
            <span className={css.subHint}>{tt('shareMarket.subscriptionsHint')}</span>
          </div>
          <div className={css.autoRow}>
            <label className={css.autoToggle}>
              <input
                type="checkbox"
                checked={autoCheck.enabled}
                disabled={busy}
                onChange={event => { updateAutoCheck({ enabled: event.target.checked }) }}
              />
              <span>{tt('shareMarket.autoCheck')}</span>
            </label>
            <select
              className={css.autoSelect}
              aria-label={tt('shareMarket.autoCheckInterval')}
              value={autoCheck.intervalHours}
              disabled={busy}
              onChange={event => { updateAutoCheck({ intervalHours: Number(event.target.value) }) }}>
              {[1, 6, 12, 24].includes(autoCheck.intervalHours)
                ? null
                : <option value={autoCheck.intervalHours}>{tt('shareMarket.autoCheckEvery', { hours: autoCheck.intervalHours })}</option>}
              {[1, 6, 12, 24].map(hours => (
                <option key={hours} value={hours}>{tt('shareMarket.autoCheckEvery', { hours })}</option>
              ))}
            </select>
            <button
              type="button"
              className={css.secondary}
              disabled={busy || subscriptions.length === 0}
              onClick={() => { void checkAllSubscriptions() }}>
              {subscriptionBusy === 'all' ? tt('shareMarket.checkingAll') : tt('shareMarket.checkAll')}
            </button>
          </div>
          <p className={css.autoHint}>{tt('shareMarket.autoCheckHint')}</p>
          {subscriptions.length === 0
            ? <p className={css.subEmpty}>{tt('shareMarket.noSubscriptions')}</p>
            : (
              <div className={css.subList}>
                {subscriptions.map(subscription => {
                  const cached = subscriptionCache[subscription.id] !== undefined
                  const checksum = subscriptionChecksum(subscription)
                  const statusLabel = subscription.status === 'latest'
                    ? tt('shareMarket.statusLatest')
                    : subscription.status === 'update'
                      ? tt('shareMarket.statusUpdate')
                      : subscription.status === 'error'
                        ? tt('shareMarket.statusError')
                        : tt('shareMarket.statusNever')
                  const statusClass = subscription.status === 'latest'
                    ? css.statusLatest
                    : subscription.status === 'update'
                      ? css.statusUpdate
                      : subscription.status === 'error'
                        ? css.statusError
                        : ''
                  return (
                    <article key={subscription.id} className={css.subCard} data-subscription-id={subscription.id}>
                      <div className={css.subMain}>
                        <strong className={css.subName}>{subscription.name}</strong>
                        <span className={css.subUrl} title={subscription.url}>{subscription.url}</span>
                        <div className={css.subMeta}>
                          <span className={`${css.status} ${statusClass}`}>{statusLabel}</span>
                          {checksum === undefined ? null : <span>{tt('shareMarket.checksum')}: {checksum.slice(0, 8)}</span>}
                          {cached ? <span>{tt('shareMarket.cached')}</span> : null}
                          {subscription.lastCheckedAt === undefined
                            ? null
                            : <span>{tt('shareMarket.checked', { time: new Date(subscription.lastCheckedAt).toLocaleString() })}</span>}
                          {subscription.error === undefined ? null : <span className={css.subError}>{subscription.error}</span>}
                        </div>
                      </div>
                      <div className={css.subActions}>
                        <button
                          type="button"
                          className={css.secondary}
                          disabled={busy}
                          onClick={() => { void checkSubscription(subscription) }}>
                          {subscriptionBusy === subscription.id ? tt('shareMarket.checking') : tt('shareMarket.checkUpdate')}
                        </button>
                        <button
                          type="button"
                          className={css.primary}
                          disabled={busy}
                          onClick={() => { void applySubscription(subscription) }}>
                          {cached ? tt('shareMarket.applyCached') : tt('shareMarket.apply')}
                        </button>
                        <button
                          type="button"
                          className={css.secondary}
                          disabled={busy}
                          onClick={() => { removeSubscription(subscription) }}>
                          {tt('shareMarket.remove')}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
        </section>

        {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
        {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}

        {packs.length === 0
          ? <p className={css.empty}>{tt('shareMarket.empty')}</p>
          : (
            <div className={css.grid}>
              {packs.map(pack => {
                const summary = templatePackSummary(pack)
                const names = packResourceNames(pack)
                const cardBusy = busyId !== null || importing || subscriptionBusy !== null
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
                          workflows: summary.workflows,
                        })}
                      </p>
                      <p className={css.names} title={names.join(' · ')}>{names.join(' · ')}</p>
                      <p className={css.cardHint}>{tt('shareMarket.conflictHint')}</p>
                      <button
                        type="button"
                        className={css.primary}
                        disabled={cardBusy}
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
          <button type="button" className={css.secondary} disabled={busy} onClick={onClose}>{tt('preview.close')}</button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
