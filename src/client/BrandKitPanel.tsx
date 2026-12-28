import { useRef, useState } from 'react'
import { errorMessage, tt } from './helpers.ts'
import {
  brandKitsFromJson,
  brandKitsToJson,
  brandKitSummary,
  loadBrandKits,
  mergeBrandKits,
  normalizeBrandKit,
  saveBrandKits,
  type BrandKit,
} from './brand-kit.ts'
import { downloadBlob } from './result-board.ts'
import css from './brand-kit-panel.module.css'

interface Draft {
  name: string
  style: string
  tone: string
  colors: string
  fonts: string
  watermark: string
}

const EMPTY_DRAFT: Draft = { name: '', style: '', tone: '', colors: '', fonts: '', watermark: '' }

function draftOf(kit: BrandKit): Draft {
  return {
    name: kit.name,
    style: kit.style,
    tone: kit.tone,
    colors: kit.colors.join(', '),
    fonts: kit.fonts.join(', '),
    watermark: kit.watermark,
  }
}

/** Settings-side CRUD for browser-local brand kits. */
export function BrandKitPanel(): React.JSX.Element {
  const [kits, setKits] = useState<BrandKit[]>(() => loadBrandKits(window.localStorage))
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const persist = (next: BrandKit[]): boolean => {
    try {
      const saved = saveBrandKits(window.localStorage, next)
      setKits(saved)
      return true
    } catch (caught) {
      setError(errorMessage(caught))
      return false
    }
  }

  const startNew = (): void => {
    setEditingId(null)
    setDraft(EMPTY_DRAFT)
    setError('')
    setNotice('')
    setFormOpen(true)
  }

  const startEdit = (kit: BrandKit): void => {
    setEditingId(kit.id)
    setDraft(draftOf(kit))
    setError('')
    setNotice('')
    setFormOpen(true)
  }

  const cancelEdit = (): void => {
    setFormOpen(false)
    setEditingId(null)
    setDraft(EMPTY_DRAFT)
    setError('')
  }

  const save = (): void => {
    setError('')
    setNotice('')
    const normalized = normalizeBrandKit({
      ...(editingId === null ? {} : { id: editingId }),
      ...draft,
      updatedAt: Date.now(),
    })
    if (normalized === undefined) {
      setError(tt('brandKit.nameRequired'))
      return
    }
    const next = editingId === null
      ? [normalized, ...kits]
      : kits.map(kit => kit.id === editingId ? normalized : kit)
    if (!persist(next)) return
    setFormOpen(false)
    setEditingId(null)
    setDraft(EMPTY_DRAFT)
    setNotice(tt('brandKit.saved'))
  }

  const remove = (kit: BrandKit): void => {
    if (!window.confirm(tt('brandKit.deleteConfirm', { name: kit.name }))) return
    setError('')
    setNotice('')
    persist(kits.filter(item => item.id !== kit.id))
  }

  const importFile = async (file: File): Promise<void> => {
    setError('')
    setNotice('')
    try {
      const incoming = brandKitsFromJson(await file.text())
      persist(mergeBrandKits(kits, incoming))
      setNotice(tt('brandKit.imported', { count: incoming.length }))
    } catch (caught) {
      setError(tt('brandKit.importFailed', { error: errorMessage(caught) }))
    }
  }

  const exportKits = (): void => {
    setError('')
    setNotice('')
    if (kits.length === 0) {
      setError(tt('brandKit.exportEmpty'))
      return
    }
    downloadBlob(new Blob([brandKitsToJson(kits)], { type: 'application/json' }), 'dsh-imagegen-brand-kits.json')
    setNotice(tt('brandKit.exported'))
  }

  return (
    <section className={css.panel} aria-label={tt('brandKit.title')}>
      <header className={css.head}>
        <div>
          <strong className={css.title}>{tt('brandKit.title')}</strong>
          <p className={css.hint}>{tt('brandKit.hint')}</p>
        </div>
        <div className={css.headActions}>
          <button type="button" className={css.button} onClick={startNew}>{tt('brandKit.new')}</button>
          <button type="button" className={css.button} onClick={() => { fileInput.current?.click() }}>{tt('brandKit.import')}</button>
          <button type="button" className={css.button} disabled={kits.length === 0} onClick={exportKits}>{tt('brandKit.export')}</button>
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
      {formOpen ? (
        <form className={css.form} onSubmit={event => { event.preventDefault(); save() }}>
          <label className={css.field}>
            <span>{tt('brandKit.name')}</span>
            <input className={css.input} value={draft.name} maxLength={40} required placeholder={tt('brandKit.namePlaceholder')}
              onChange={event => { setDraft(current => ({ ...current, name: event.target.value })) }} />
          </label>
          <label className={css.field}>
            <span>{tt('brandKit.style')}</span>
            <textarea className={css.textarea} value={draft.style} maxLength={240} rows={3} placeholder={tt('brandKit.stylePlaceholder')}
              onChange={event => { setDraft(current => ({ ...current, style: event.target.value })) }} />
          </label>
          <label className={css.field}>
            <span>{tt('brandKit.tone')}</span>
            <input className={css.input} value={draft.tone} maxLength={120} placeholder={tt('brandKit.tonePlaceholder')}
              onChange={event => { setDraft(current => ({ ...current, tone: event.target.value })) }} />
          </label>
          <label className={css.field}>
            <span>{tt('brandKit.colors')}</span>
            <input className={css.input} value={draft.colors} placeholder={tt('brandKit.colorsPlaceholder')}
              onChange={event => { setDraft(current => ({ ...current, colors: event.target.value })) }} />
          </label>
          <label className={css.field}>
            <span>{tt('brandKit.fonts')}</span>
            <input className={css.input} value={draft.fonts} placeholder={tt('brandKit.fontsPlaceholder')}
              onChange={event => { setDraft(current => ({ ...current, fonts: event.target.value })) }} />
          </label>
          <label className={css.field}>
            <span>{tt('brandKit.watermark')}</span>
            <input className={css.input} value={draft.watermark} maxLength={80} placeholder={tt('brandKit.watermarkPlaceholder')}
              onChange={event => { setDraft(current => ({ ...current, watermark: event.target.value })) }} />
          </label>
          <div className={css.actions}>
            <button type="button" className={css.button} onClick={cancelEdit}>{tt('brandKit.cancel')}</button>
            <button type="submit" className={css.primary}>{tt('brandKit.save')}</button>
          </div>
        </form>
      ) : null}
      {kits.length === 0
        ? <p className={css.empty}>{tt('brandKit.empty')}</p>
        : (
          <ul className={css.list}>
            {[...kits].sort((left, right) => right.updatedAt - left.updatedAt).map(kit => (
              <li key={kit.id} className={css.row}>
                <div className={css.rowText}>
                  <strong className={css.rowName}>{kit.name}</strong>
                  {brandKitSummary(kit) === '' ? null : <span className={css.rowSummary}>{brandKitSummary(kit)}</span>}
                  {kit.fonts.length === 0 && kit.watermark === '' ? null : (
                    <span className={css.meta}>
                      {kit.fonts.length > 0 ? tt('brandKit.fontsMeta', { fonts: kit.fonts.join(', ') }) : ''}
                      {kit.fonts.length > 0 && kit.watermark !== '' ? ' · ' : ''}
                      {kit.watermark !== '' ? tt('brandKit.watermarkMeta', { text: kit.watermark }) : ''}
                    </span>
                  )}
                  {kit.colors.length === 0 ? null : (
                    <span className={css.swatches} aria-hidden="true">
                      {kit.colors.map(color => <span key={color} className={css.swatch} style={{ backgroundColor: color }} />)}
                    </span>
                  )}
                </div>
                <div className={css.rowActions}>
                  <button type="button" className={css.button} onClick={() => { startEdit(kit) }}>{tt('brandKit.edit')}</button>
                  <button type="button" className={`${css.button} ${css.danger}`} onClick={() => { remove(kit) }}>{tt('brandKit.delete')}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      <p className={css.local}>{tt('brandKit.local')}</p>
      {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
      {notice === '' ? null : <p className={css.notice} role="status">{notice}</p>}
    </section>
  )
}
