import { useEffect, useState } from 'react'
import { Check, Copy, Globe, RefreshCw, Trash2 } from 'lucide-react'
import type { ImageGenApi } from './api.ts'
import type { ImageBedLink } from '../protocol.ts'
import { IMAGE_BED_API } from '../protocol.ts'
import { tt, errorMessage } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './storage-usage.module.css'

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Manage images published to the self-hosted image bed. */
export function ImageBedPanel(props: { api: ImageGenApi }) {
  useImageGenLanguageTick()
  const [links, setLinks] = useState<ImageBedLink[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyToken, setBusyToken] = useState<string | null>(null)
  const [copiedToken, setCopiedToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      setLinks(await props.api.imageBedList())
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

  const copy = async (link: ImageBedLink): Promise<void> => {
    setError(null)
    try {
      await navigator.clipboard.writeText(link.url)
      setCopiedToken(link.record.token)
      window.setTimeout(() => { setCopiedToken(current => current === link.record.token ? null : current) }, 1800)
    } catch (caught) {
      setError(tt('imageBed.copyFailed', { error: errorMessage(caught), url: link.url }))
    }
  }

  const revoke = async (link: ImageBedLink): Promise<void> => {
    if (busyToken !== null) return
    if (!window.confirm(tt('imageBed.revokeConfirm'))) return
    setBusyToken(link.record.token)
    setError(null)
    try {
      await props.api.imageBedRevoke(link.record.token)
      setLinks(current => current === null ? current : current.filter(candidate => candidate.record.token !== link.record.token))
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusyToken(null)
    }
  }

  return (
    <div className={css.panel} data-image-bed="">
      <div className={css.head}>
        <div>
          <div className={css.title}><Globe size={15} aria-hidden="true" />{tt('imageBed.title')}</div>
          <p className={css.hint}>{tt('imageBed.hint')}</p>
        </div>
        <div className={css.headActions}>
          <button
            type="button"
            className={css.button}
            disabled={loading}
            onClick={() => { void load() }}
            title={tt('imageBed.refresh')}
            aria-label={tt('imageBed.refresh')}
          >
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
      {links === null && loading ? <p className={css.empty}>{tt('imageBed.loading')}</p> : null}
      {links !== null && links.length === 0 ? <p className={css.empty}>{tt('imageBed.empty')}</p> : null}
      {links !== null && links.length > 0 ? (
        <>
          <p className={css.total}>{tt('imageBed.count', { count: links.length })}</p>
          <ul className={css.list}>
            {links.map((link) => (
              <li key={link.record.token} className={css.row} data-image-bed-row={link.record.token}>
                <img
                  src={`${IMAGE_BED_API.image}/${link.record.token}`}
                  alt={link.record.title ?? tt('imageBed.previewAlt')}
                  style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6 }}
                  loading="lazy"
                />
                <div style={{ minWidth: 0, display: 'grid', gap: 2 }}>
                  <span className={css.label} title={link.url}>
                    {link.record.title ?? new Date(link.record.createdAt).toLocaleString()}
                  </span>
                  <span className={css.path} title={link.url}>{link.url}</span>
                </div>
                <span className={css.value}>{formatBytes(link.record.size)} · {tt('imageBed.views', { count: link.record.views })}</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className={css.button}
                    onClick={() => { void copy(link) }}
                    title={tt('imageBed.copy')}
                    aria-label={tt('imageBed.copy')}
                  >
                    {copiedToken === link.record.token ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    className={css.button}
                    disabled={busyToken !== null}
                    onClick={() => { void revoke(link) }}
                    title={tt('imageBed.revoke')}
                    aria-label={tt('imageBed.revoke')}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}
