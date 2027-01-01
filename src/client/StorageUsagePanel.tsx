import { useEffect, useState } from 'react'
import { Archive, Download, HardDrive, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import { tt, errorMessage } from './helpers.ts'
import type { BackupFileInfo, BackupScope, StorageAudit, StorageCleanAction, StorageUsage, StorageUsageCategoryId } from '../protocol.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import { DataFolderDialog } from './DataFolderDialog.tsx'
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
  const [audit, setAudit] = useState<StorageAudit | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyAction, setBusyAction] = useState<StorageCleanAction | null>(null)
  const [expiredDays, setExpiredDays] = useState(30)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const [folderPath, setFolderPath] = useState<string | null>(null)
  const [backups, setBackups] = useState<BackupFileInfo[]>([])
  const [backupsLoading, setBackupsLoading] = useState(false)
  const [backupBusy, setBackupBusy] = useState<BackupScope | 'restore' | null>(null)
  const [backupMessage, setBackupMessage] = useState<string | null>(null)
  const [backupError, setBackupError] = useState<string | null>(null)

  const load = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      setUsage(await props.api.storageUsage())
    } catch (caught) {
      setError(errorMessage(caught))
      setLoading(false)
      return
    }
    try {
      setAudit(await props.api.storageAudit(expiredDays))
    } catch (caught) {
      setAudit(null)
      setError(errorMessage(caught))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.api, expiredDays])

  const loadBackups = async (): Promise<void> => {
    setBackupsLoading(true)
    try {
      setBackups(await props.api.backupList())
    } catch (caught) {
      setBackupError(errorMessage(caught))
    } finally {
      setBackupsLoading(false)
    }
  }

  useEffect(() => {
    void loadBackups()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.api])

  const runBackup = async (scope: BackupScope): Promise<void> => {
    if (backupBusy !== null) return
    setBackupBusy(scope)
    setBackupError(null)
    setBackupMessage(null)
    try {
      const result = await props.api.backupExport(scope)
      setBackupMessage(tt('backup.done', {
        name: result.file.name,
        size: formatBytes(result.bytes),
        location: result.file.source === 'download' ? tt('backup.locationDownload') : tt('backup.locationInternal'),
      }))
      await loadBackups()
      await load()
    } catch (caught) {
      setBackupError(tt('backup.failed', { message: errorMessage(caught) }))
    } finally {
      setBackupBusy(null)
    }
  }

  const restoreBackup = async (file: BackupFileInfo): Promise<void> => {
    if (backupBusy !== null) return
    if (!window.confirm(tt('backup.restoreConfirm', { name: file.name }))) return
    setBackupBusy('restore')
    setBackupError(null)
    setBackupMessage(null)
    try {
      const result = await props.api.backupRestore(file.source, file.name)
      setBackupMessage(tt('backup.restoreDone', { count: result.restored, snapshot: result.preRestoreBackup ?? tt('backup.noSnapshot') }))
      window.setTimeout(() => { window.location.reload() }, 1500)
    } catch (caught) {
      setBackupError(tt('backup.failed', { message: errorMessage(caught) }))
    } finally {
      setBackupBusy(null)
    }
  }

  const openFolder = async (): Promise<void> => {
    setOpening(true)
    setError(null)
    try {
      const result = await props.api.openDataFolder('root')
      if (!result.opened) setFolderPath(result.path)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setOpening(false)
    }
  }

  const runClean = async (action: StorageCleanAction): Promise<void> => {
    if (busyAction !== null) return
    setBusyAction(action)
    setError(null)
    setMessage(null)
    try {
      const result = await props.api.storageClean(action, expiredDays)
      setUsage(result.usage)
      setAudit(await props.api.storageAudit(expiredDays))
      setMessage(tt('storageUsage.cleaned', { files: result.removedFiles, size: formatBytes(result.freedBytes) }))
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusyAction(null)
    }
  }

  const confirmClean = (action: StorageCleanAction): void => {
    if (audit === null || busyAction !== null) return
    if (action === 'thumbs') {
      if (window.confirm(tt('storageUsage.thumbsConfirm'))) void runClean('thumbs')
      return
    }
    if (action === 'orphans') {
      if (audit.orphans.files === 0) return
      if (window.confirm(tt('storageUsage.orphansConfirm', { count: audit.orphans.files, size: formatBytes(audit.orphans.bytes) }))) void runClean('orphans')
      return
    }
    const expired = audit.trash.history.expiredEntries + audit.trash.gallery.expiredEntries
    if (expired === 0) return
    const expiredBytes = audit.trash.history.expiredBytes + audit.trash.gallery.expiredBytes
    if (window.confirm(tt('storageUsage.trashConfirm', { count: expired, days: expiredDays, size: formatBytes(expiredBytes) }))) void runClean('trash')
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
      {folderPath !== null ? <DataFolderDialog api={props.api} folder="root" path={folderPath} onClose={() => { setFolderPath(null) }} /> : null}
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
          {audit !== null ? (
            <div className={css.governance} data-storage-governance="">
              <div className={css.governanceHead}>
                <div className={css.title}><Trash2 size={15} aria-hidden="true" />{tt('storageUsage.governance')}</div>
                <p className={css.hint}>{tt('storageUsage.governanceHint')}</p>
              </div>
              <div className={css.actionRow} data-storage-action="thumbs">
                <div className={css.actionText}>
                  <span className={css.actionLabel}>{tt('storageUsage.thumbs')}</span>
                  <span className={css.actionMeta}>{tt('storageUsage.meta', { files: audit.thumbnails.files, size: formatBytes(audit.thumbnails.bytes) })}</span>
                </div>
                <button type="button" className={css.actionButton} disabled={busyAction !== null || audit.thumbnails.files === 0} onClick={() => confirmClean('thumbs')}>
                  {busyAction === 'thumbs' ? tt('storageUsage.cleaning') : tt('storageUsage.cleanThumbs')}
                </button>
              </div>
              <div className={css.actionRow} data-storage-action="orphans">
                <div className={css.actionText}>
                  <span className={css.actionLabel}>{tt('storageUsage.orphans')}</span>
                  <span className={css.actionMeta}>{audit.orphans.files === 0 ? tt('storageUsage.orphansNone') : tt('storageUsage.meta', { files: audit.orphans.files, size: formatBytes(audit.orphans.bytes) })}</span>
                </div>
                <button type="button" className={css.actionButton} disabled={busyAction !== null || audit.orphans.files === 0} onClick={() => confirmClean('orphans')}>
                  {busyAction === 'orphans' ? tt('storageUsage.cleaning') : tt('storageUsage.orphansClean')}
                </button>
              </div>
              <div className={css.actionRow} data-storage-action="trash">
                <div className={css.actionText}>
                  <span className={css.actionLabel}>{tt('storageUsage.trashTitle')}</span>
                  <span className={css.actionMeta}>
                    {tt('storageUsage.trashSummary', {
                      history: audit.trash.history.entries,
                      gallery: audit.trash.gallery.entries,
                      days: expiredDays,
                      expired: audit.trash.history.expiredEntries + audit.trash.gallery.expiredEntries,
                      size: formatBytes(audit.trash.history.expiredBytes + audit.trash.gallery.expiredBytes),
                    })}
                  </span>
                </div>
                <div className={css.trashControls}>
                  <label className={css.daysLabel}>
                    {tt('storageUsage.retentionDays')}
                    <select className={css.daysSelect} value={expiredDays} disabled={busyAction !== null || loading} onChange={event => setExpiredDays(Number(event.target.value))}>
                      {[7, 30, 90, 180].map(days => <option key={days} value={days}>{days}</option>)}
                    </select>
                  </label>
                  <button
                    type="button"
                    className={css.actionButton}
                    disabled={busyAction !== null || audit.trash.history.expiredEntries + audit.trash.gallery.expiredEntries === 0}
                    onClick={() => confirmClean('trash')}
                  >
                    {busyAction === 'trash' ? tt('storageUsage.cleaning') : tt('storageUsage.trashClean')}
                  </button>
                </div>
              </div>
              {message !== null ? <p className={css.message} role="status">{message}</p> : null}
            </div>
          ) : null}
          <div className={css.governance} data-storage-backup="">
            <div className={css.governanceHead}>
              <div className={css.title}><Archive size={15} aria-hidden="true" />{tt('backup.title')}</div>
              <p className={css.hint}>{tt('backup.hint')}</p>
            </div>
            <div className={css.actionRow} data-backup-action="export-full">
              <div className={css.actionText}>
                <span className={css.actionLabel}>{tt('backup.exportFull')}</span>
              </div>
              <button type="button" className={css.actionButton} disabled={backupBusy !== null} onClick={() => { void runBackup('full') }}>
                <Download size={14} aria-hidden="true" />
                {backupBusy === 'full' ? tt('backup.exporting') : tt('backup.exportFull')}
              </button>
            </div>
            <div className={css.actionRow} data-backup-action="export-meta">
              <div className={css.actionText}>
                <span className={css.actionLabel}>{tt('backup.exportMeta')}</span>
                <span className={css.actionMeta}>{tt('backup.exportMetaHint')}</span>
              </div>
              <button type="button" className={css.actionButton} disabled={backupBusy !== null} onClick={() => { void runBackup('meta') }}>
                <Upload size={14} aria-hidden="true" />
                {backupBusy === 'meta' ? tt('backup.exporting') : tt('backup.exportMeta')}
              </button>
            </div>
            <div className={css.actionRow} data-backup-action="list">
              <div className={css.actionText}>
                <span className={css.actionLabel}>{tt('backup.listTitle')}</span>
                <span className={css.actionMeta}>
                  {backupsLoading
                    ? tt('backup.listLoading')
                    : backups.length === 0
                      ? tt('backup.listEmpty')
                      : tt('backup.entries', { entries: backups.length, size: formatBytes(backups.reduce((sum, file) => sum + file.bytes, 0)) })}
                </span>
              </div>
              <button type="button" className={css.button} disabled={backupsLoading || backupBusy !== null} onClick={() => { void loadBackups() }} title={tt('usage.refresh')} aria-label={tt('usage.refresh')}>
                <RefreshCw size={14} aria-hidden="true" />
              </button>
            </div>
            {backups.map(file => (
              <div key={`${file.source}:${file.name}`} className={css.actionRow} data-backup-file={file.name}>
                <div className={css.actionText}>
                  <span className={css.actionLabel}>{file.name}</span>
                  <span className={css.actionMeta}>
                    {formatBytes(file.bytes)} · {file.source === 'download' ? tt('backup.sourceDownload') : tt('backup.sourceInternal')}
                  </span>
                </div>
                <button type="button" className={css.actionButton} disabled={backupBusy !== null} onClick={() => { void restoreBackup(file) }}>
                  <RotateCcw size={14} aria-hidden="true" />
                  {backupBusy === 'restore' ? tt('backup.restoring') : tt('backup.restore')}
                </button>
              </div>
            ))}
            {backupError !== null ? <p className={css.error} role="alert">{backupError}</p> : null}
            {backupMessage !== null ? <p className={css.message} role="status">{backupMessage}</p> : null}
            <p className={css.hint}>{tt('backup.restoreNote')}</p>
          </div>
        </>
      ) : null}
    </div>
  )
}
