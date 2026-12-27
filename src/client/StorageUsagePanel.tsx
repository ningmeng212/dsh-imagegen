import { useEffect, useState } from 'react'
import { HardDrive, RefreshCw } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import { tt, errorMessage } from './helpers.ts'
import type { StorageUsage, StorageUsageCategoryId } from '../protocol.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './storage-usage.module.css'

const CATEGORY_KEYS: Record<StorageUsageCategoryId, string> = {
  history: 'storageUsage.history',
  gallery: 'storageUsage.gallery',
  thumbs: 'storageUsage.thumbs',
  canvas: 'storageUsage.canvas',
  templates: 'storageUsage.templates',
  prompts: 'storageUsage.prompts',
  recipes: 'storageUsage.recipes',
  other: 'storageUsage.other',
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** index
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`
}

/** Local data directory disk usage, grouped by feature. */
export function StorageUsagePanel(props: { api: ImageGenApi }) {
  useImageGenLanguageTick()
  const [usage, setUsage] = useState<StorageUsage | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)

  const load = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      setUsage(await props.api.storageUsage())
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.api])

  const openFolder = async (): Promise<void> => {
    setOpening(true)
    setError(null)
    try {
      await props.api.openDataFolder('root')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setOpening(false)
    }
  }

  const total = usage?.totalBytes ?? 0
  return (
    <div className={css.panel} data-storage-usage="">
      <div className={css.head}>
        <div>
          <div className={css.title}><HardDrive size={15} aria-hidden="true" />{tt('storageUsage.title')}</div>
          <p className={css.hint}>{tt('storageUsage.hint')}</p>
        </div>
        <div className={css.headActions}>
          <button type="button" className={css.button} disabled={loading} onClick={() => { void load() }} title={tt('usage.refresh')} aria-label={tt('usage.refresh')}>
            <RefreshCw size={14} aria-hidden="true" />
          </button>
          <button type="button" className={css.button} disabled={opening} onClick={() => { void openFolder() }}>{tt('storageUsage.openFolder')}</button>
        </div>
      </div>
      {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
      {usage === null && loading ? <p className={css.empty}>{tt('usage.loading')}</p> : null}
      {usage !== null ? (
        <>
          <p className={css.total}>{tt('storageUsage.total', { size: formatBytes(total), files: usage.totalFiles })}</p>
          <ul className={css.list}>
            {usage.categories.filter(category => category.files > 0 || category.id === 'history').map(category => {
              const share = total > 0 ? Math.max(2, Math.round(category.bytes / total * 100)) : 0
              return (
                <li key={category.id} className={css.row} data-storage-category={category.id}>
                  <span className={css.label}>{tt(CATEGORY_KEYS[category.id] as never)}</span>
                  <span className={css.bar}><span className={css.barFill} style={{ width: `${share}%` }} /></span>
                  <span className={css.value}>{formatBytes(category.bytes)}</span>
                  <span className={css.files}>{tt('storageUsage.files', { count: category.files })}</span>
                </li>
              )
            })}
          </ul>
          <p className={css.path}>{tt('storageUsage.path', { path: usage.root })}</p>
        </>
      ) : null}
    </div>
  )
}
