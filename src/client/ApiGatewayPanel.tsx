/**
 * Owner-facing API gateway management: create/revoke Bearer keys and show the
 * OpenAI-compatible base URL. Raw keys are only returned once at creation.
 */

import { useEffect, useState } from 'react'
import { API_GATEWAY_API, type GatewayKeyRecord, type GatewayKeyOverview } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import { errorMessage, tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './api-gateway-panel.module.css'

export interface ApiGatewayPanelProps {
  api: ImageGenApi
}

function formatTime(value: number): string {
  try { return new Date(value).toLocaleString() } catch { return String(value) }
}

export function ApiGatewayPanel({ api }: ApiGatewayPanelProps) {
  useImageGenLanguageTick()
  const t = tt
  const [overview, setOverview] = useState<GatewayKeyOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [created, setCreated] = useState<{ key: string; record: GatewayKeyRecord } | null>(null)
  const [copied, setCopied] = useState(false)

  const refresh = async (): Promise<void> => {
    setLoading(true)
    try {
      setOverview(await api.gatewayKeys())
      setError(null)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  const create = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await api.gatewayKeyCreate(name.trim() === '' ? {} : { name: name.trim() })
      setCreated({ key: result.key, record: result.record })
      setOverview(result.overview)
      setName('')
    } catch (cause) {
      setError(t('gateway.createFailed', { error: errorMessage(cause) }))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (record: GatewayKeyRecord): Promise<void> => {
    if (busy) return
    if (!window.confirm(t('gateway.revokeConfirm'))) return
    setBusy(true)
    setError(null)
    try {
      setOverview(await api.gatewayKeyRevoke(record.id))
      if (created?.record.id === record.id) setCreated(null)
    } catch (cause) {
      setError(t('gateway.revokeFailed', { error: errorMessage(cause) }))
    } finally {
      setBusy(false)
    }
  }

  const copyKey = async (): Promise<void> => {
    if (created === null) return
    try {
      await navigator.clipboard.writeText(created.key)
      setCopied(true)
      setError(null)
    } catch (cause) {
      setError(t('gateway.copyFailed', { error: errorMessage(cause) }))
    }
  }

  const baseUrl = typeof window === 'undefined' ? '' : `${window.location.origin}/api/dsh-imagegen/gateway/v1`
  const mcpUrl = typeof window === 'undefined' ? '' : `${window.location.origin}/api/dsh-imagegen/gateway/mcp`
  const keys = overview?.keys ?? []

  return (
    <section className={css.panel} data-api-gateway="">
      <div className={css.head}>
        <div>
          <h3 className={css.title}>{t('gateway.title')}</h3>
          <p className={css.hint}>{t('gateway.hint')}</p>
        </div>
      </div>
      <p className={css.notice} data-gateway-trusted={overview?.trustedHost ? 'true' : 'false'}>
        {overview?.trustedHost ? t('gateway.trustedOn') : t('gateway.trustedOff')}
      </p>
      {overview === null && loading ? <p className={css.empty}>{t('gateway.loading')}</p> : null}
      {overview !== null ? (
        <dl className={css.endpoints}>
          <div><dt>{t('gateway.baseUrl')}</dt><dd><code>{baseUrl}</code></dd></div>
          <div><dt>{t('gateway.endpointModels')}</dt><dd><code>GET {baseUrl}/models</code></dd></div>
          <div><dt>{t('gateway.endpointImages')}</dt><dd><code>POST {baseUrl}/images/generations</code></dd></div>
          <div><dt>{t('gateway.endpointMcp')}</dt><dd><code>POST {mcpUrl}</code></dd></div>
        </dl>
      ) : null}
      <div className={css.createRow}>
        <input
          className={css.input}
          value={name}
          maxLength={60}
          placeholder={t('gateway.namePlaceholder')}
          onChange={event => { setName(event.target.value) }}
          aria-label={t('gateway.namePlaceholder')}
        />
        <button type="button" className={css.button} disabled={busy || loading} data-gateway-create="" onClick={() => { void create() }}>
          {t(busy ? 'gateway.creating' : 'gateway.create')}
        </button>
      </div>
      {error !== null ? <p className={css.error} role="alert">{error}</p> : null}
      {created !== null ? (
        <div className={css.created} data-gateway-created="">
          <p className={css.createdTitle}>{t('gateway.secretNotice')}</p>
          <div className={css.createdRow}>
            <code className={css.secret}>{created.key}</code>
            <button type="button" className={css.smallButton} onClick={() => { void copyKey() }}>
              {t(copied ? 'gateway.copied' : 'gateway.copy')}
            </button>
          </div>
          <pre className={css.curl}>{`curl ${window.location.origin}${API_GATEWAY_API.images} \\
  -H "Authorization: Bearer ${created.key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-image-2.6-sunburst","prompt":"a cat","size":"1024x1024"}'`}</pre>
        </div>
      ) : null}
      {keys.length === 0 ? (loading ? null : <p className={css.empty}>{t('gateway.empty')}</p>) : (
        <ul className={css.list}>
          {keys.map(record => (
            <li key={record.id} className={css.item} data-gateway-key={record.id}>
              <div className={css.itemMain}>
                <span className={css.itemName}>{record.name || t('gateway.unnamed')}</span>
                <span className={css.itemMeta}>{record.prefix} · {t('gateway.createdAt')} {formatTime(record.createdAt)}</span>
                {record.revokedAt !== undefined ? <span className={css.revoked}>{t('gateway.revokedAt')} {formatTime(record.revokedAt)}</span> : null}
              </div>
              {record.revokedAt === undefined ? (
                <button type="button" className={css.dangerButton} disabled={busy} onClick={() => { void revoke(record) }}>
                  {t('gateway.revoke')}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
