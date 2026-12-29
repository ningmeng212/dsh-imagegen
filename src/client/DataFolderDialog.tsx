import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ImageGenApi } from './api.ts'
import type { DataFolderId, DataFolderListing } from '../protocol.ts'
import { downloadUrl } from './result-board.ts'
import { errorMessage, tt } from './helpers.ts'
import css from './data-folder-dialog.module.css'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function canDownload(name: string): boolean {
  return /\.(png|jpe?g|webp|gif|bmp|svg|json|txt|md|zip)$/i.test(name)
}

/** In-app data directory browser, used when a phone has no OS file-manager launcher. */
export function DataFolderDialog({ api, folder, path, onClose }: {
  api: ImageGenApi
  folder: DataFolderId
  path: string
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [relativePath, setRelativePath] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [listing, setListing] = useState<DataFolderListing | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyFile, setBusyFile] = useState<string | null>(null)

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    api.dataFolderList(folder, relativePath)
      .then(result => { if (!cancelled) setListing(result) })
      .catch(caught => { if (!cancelled) setError(errorMessage(caught)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [api, folder, relativePath, reloadToken])

  const download = async (name: string, filePath: string): Promise<void> => {
    if (!canDownload(name)) {
      setError(tt('dataFolder.unsupported'))
      return
    }
    setBusyFile(filePath)
    setError(null)
    try {
      await downloadUrl(api.dataFolderFileUrl(folder, filePath), name)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusyFile(null)
    }
  }

  const currentPath = listing?.path ?? path
  const canGoUp = relativePath !== ''
  const up = (): void => setRelativePath(relativePath.split('/').slice(0, -1).join('/'))

  return createPortal(
    <dialog ref={dialog} className={css.dialog} data-data-folder-dialog="" aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.body}>
        <header className={css.header}>
          <div>
            <h2 id={heading}>{tt('dataFolder.title')}</h2>
            <p className={css.hint}>{tt('dataFolder.hint')}</p>
          </div>
          <button type="button" className={css.close} onClick={onClose} aria-label={tt('dataFolder.close')}>×</button>
        </header>
        <div className={css.pathRow}>
          <span className={css.pathLabel}>{tt('dataFolder.path')}</span>
          <code className={css.path} title={currentPath}>{currentPath}</code>
        </div>
        <div className={css.toolbar}>
          <button type="button" className={css.toolButton} disabled={!canGoUp} onClick={up}>{tt('dataFolder.up')}</button>
          <button type="button" className={css.toolButton} onClick={() => { setReloadToken(value => value + 1) }}>{tt('dataFolder.refresh')}</button>
        </div>
        {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
        {loading && listing === null ? <p className={css.empty}>{tt('dataFolder.loading')}</p> : null}
        {listing !== null ? (
          <ul className={css.list}>
            {listing.entries.map(entry => (
              <li key={entry.path} className={css.row}>
                {entry.directory ? (
                  <button type="button" className={css.folderButton} onClick={() => setRelativePath(entry.path)}>
                    <span className={css.folderIcon} aria-hidden="true">▸</span>
                    <span>{entry.name}</span>
                  </button>
                ) : (
                  <>
                    <span className={css.fileName}>{entry.name}</span>
                    <span className={css.meta}>{formatBytes(entry.size)}</span>
                    <button type="button" className={css.downloadButton} disabled={busyFile === entry.path || !canDownload(entry.name)}
                      title={canDownload(entry.name) ? undefined : tt('dataFolder.unsupported')}
                      onClick={() => { void download(entry.name, entry.path) }}>
                      {tt('dataFolder.download')}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {listing !== null && listing.entries.length === 0 ? <p className={css.empty}>{tt('dataFolder.empty')}</p> : null}
        {listing?.truncated === true ? <p className={css.empty}>{tt('dataFolder.truncated', { count: listing.entries.length })}</p> : null}
        <footer className={css.footer}>
          <button type="button" className={css.closeButton} onClick={onClose}>{tt('dataFolder.close')}</button>
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
