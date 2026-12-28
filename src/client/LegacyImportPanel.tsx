import { useEffect, useState } from 'react'
import { History, RefreshCw } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import type { LegacyImportPreview, LegacyImportResult } from '../protocol.ts'
import { tt, errorMessage } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './storage-usage.module.css'

/** Import the legacy shanliuling/dsh-image-gen gallery mirror into this plugin. */
export function LegacyImportPanel(props: { api: ImageGenApi }) {
  useImageGenLanguageTick()
  const [preview, setPreview] = useState<LegacyImportPreview | null>(null)
  const [loading, setLoading] = useState(false)
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      setPreview(await props.api.legacyImportPreview())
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

  const run = async (): Promise<void> => {
    if (preview === null || running || preview.importable === 0 || !preview.attachmentsAvailable) return
    if (!window.confirm(tt('legacyImport.confirm', { count: preview.importable }))) return
    setRunning(true)
    setError(null)
    setMessage(null)
    let result: LegacyImportResult | null = null
    try {
      result = await props.api.legacyImportRun()
      setMessage(tt('legacyImport.result', { imported: result.imported, failed: result.failed }))
    } catch (caught) {
      setError(errorMessage(caught))
    }
    try {
      setPreview(await props.api.legacyImportPreview())
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setRunning(false)
    }
  }

  const skipped = preview === null ? 0 : preview.skippedInvalid + preview.skippedDeleted
  return (
    <div className={css.panel} data-legacy-import="">
      <div className={css.head}>
        <div>
          <div className={css.title}><History size={15} aria-hidden="true" />{tt('legacyImport.title')}</div>
          <p className={css.hint}>{tt('legacyImport.hint')}</p>
        </div>
        <div className={css.headActions}>
          <button
            type="button"
            className={css.button}
            disabled={loading || running}
            onClick={() => { void load() }}
            title={tt('legacyImport.recheck')}
            aria-label={tt('legacyImport.recheck')}
          >
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
      {preview === null && loading ? <p className={css.empty}>{tt('usage.loading')}</p> : null}
      {preview !== null ? (
        <>
          <p className={css.path}>{tt('legacyImport.path', { path: preview.sourceDir })}</p>
          {!preview.available ? (
            <p className={css.empty}>{tt('legacyImport.missing')}</p>
          ) : preview.candidates === 0 ? (
            <p className={css.empty}>{tt('legacyImport.empty')}</p>
          ) : (
            <>
              <p className={css.total}>
                {tt('legacyImport.summary', {
                  candidates: preview.candidates,
                  importable: preview.importable,
                  alreadyImported: preview.alreadyImported,
                })}
              </p>
              {skipped > 0 ? (
                <p className={css.hint}>
                  {tt('legacyImport.skipped', {
                    invalid: preview.skippedInvalid,
                    deleted: preview.skippedDeleted,
                  })}
                </p>
              ) : null}
              {!preview.attachmentsAvailable ? (
                <p className={css.error} role="status">{tt('legacyImport.attachmentsMissing')}</p>
              ) : null}
              <div className={css.actionRow} data-legacy-import-action="run">
                <div className={css.actionText}>
                  <span className={css.actionLabel}>{tt('legacyImport.title')}</span>
                  <span className={css.actionMeta}>{tt('legacyImport.actionHint')}</span>
                </div>
                <button
                  type="button"
                  className={css.actionButton}
                  disabled={loading || running || preview.importable === 0 || !preview.attachmentsAvailable}
                  onClick={() => { void run() }}
                >
                  {running ? tt('legacyImport.running') : tt('legacyImport.import')}
                </button>
              </div>
            </>
          )}
          {message !== null ? <p className={css.message} role="status">{message}</p> : null}
        </>
      ) : null}
    </div>
  )
}
