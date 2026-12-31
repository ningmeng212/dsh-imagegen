/**
 * Owner-facing management for remote guest invitations. Invite codes and
 * device tokens never come back from the list route; a freshly created code
 * is shown once and can be copied into the guest portal link.
 */

import { useEffect, useState } from 'react'
import { REMOTE_INVITE_API, type RemoteDeviceRecord, type RemoteInviteAuditAction, type RemoteInviteAuditEvent, type RemoteInviteOverview, type RemoteInviteRecord, type RemoteInviteScope } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import { errorMessage, tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './remote-invite-panel.module.css'

export interface RemoteInvitePanelProps {
  api: ImageGenApi
}

interface CreatedInvite {
  code: string
  name: string
  scope: RemoteInviteScope
  expiresAt: number
}

function inviteStatus(invite: RemoteInviteRecord, now = Date.now()): 'active' | 'used' | 'expired' | 'revoked' {
  if (invite.revokedAt !== undefined) return 'revoked'
  if (invite.expiresAt <= now) return 'expired'
  if (invite.uses >= invite.maxUses) return 'used'
  return 'active'
}

function formatTime(value: number): string {
  try { return new Date(value).toLocaleString() } catch { return String(value) }
}

function portalUrl(): string {
  if (typeof window === 'undefined') return REMOTE_INVITE_API.portal
  return `${window.location.origin}${REMOTE_INVITE_API.portal}`
}

function auditKey(action: RemoteInviteAuditAction): 'remoteInvites.audit.invite-created' | 'remoteInvites.audit.invite-redeemed' | 'remoteInvites.audit.invite-revoked' | 'remoteInvites.audit.device-revoked' | 'remoteInvites.audit.device-denied' {
  switch (action) {
    case 'invite-created': return 'remoteInvites.audit.invite-created'
    case 'invite-redeemed': return 'remoteInvites.audit.invite-redeemed'
    case 'invite-revoked': return 'remoteInvites.audit.invite-revoked'
    case 'device-revoked': return 'remoteInvites.audit.device-revoked'
    case 'device-denied': return 'remoteInvites.audit.device-denied'
  }
}

export function RemoteInvitePanel({ api }: RemoteInvitePanelProps) {
  useImageGenLanguageTick()
  const t = tt
  const [overview, setOverview] = useState<RemoteInviteOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [scope, setScope] = useState<RemoteInviteScope>('read-only')
  const [ttlHours, setTtlHours] = useState('24')
  const [maxUses, setMaxUses] = useState('1')
  const [created, setCreated] = useState<CreatedInvite | null>(null)
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)

  const refresh = async (): Promise<void> => {
    setLoading(true)
    try {
      const next = await api.remoteInvites()
      setOverview(next)
      setError(null)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [])

  useEffect(() => {
    if (copied === null) return
    const timer = window.setTimeout(() => setCopied(null), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = async (value: string, kind: 'code' | 'link'): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(kind)
      setError(null)
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  const create = async (): Promise<void> => {
    const ttl = Number(ttlHours)
    const uses = Number(maxUses)
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 720) {
      setError(t('remoteInvites.ttlInvalid'))
      return
    }
    if (!Number.isInteger(uses) || uses < 1 || uses > 20) {
      setError(t('remoteInvites.usesInvalid'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await api.remoteInviteCreate({
        name: name.trim(),
        scope,
        ttlHours: ttl,
        maxUses: uses,
      })
      setOverview(result.overview)
      setCreated({ code: result.code, name: result.invite.name, scope: result.invite.scope, expiresAt: result.invite.expiresAt })
      setName('')
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (target: { inviteId: string } | { deviceId: string }): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setOverview(await api.remoteInviteRevoke(target))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const invites = overview?.invites ?? []
  const devices = overview?.devices ?? []
  const audit: RemoteInviteAuditEvent[] = overview?.audit ?? []
  const trusted = overview?.trustedHost === true
  const scopeLabel = (value: RemoteInviteScope): string => value === 'manage'
    ? t('remoteInvites.scopeManage')
    : value === 'generate' ? t('remoteInvites.scopeGenerate') : t('remoteInvites.scopeReadOnly')

  return (
    <section className={css.panel} data-remote-invites="">
      <div className={css.head}>
        <div>
          <h3 className={css.title}>{t('remoteInvites.title')}</h3>
          <p className={css.hint}>{t('remoteInvites.hint')}</p>
        </div>
        <button type="button" className={css.secondary} disabled={loading || busy} onClick={() => { void refresh() }}>
          {loading ? t('remoteInvites.loading') : t('remoteInvites.refresh')}
        </button>
      </div>

      {!loading && overview !== null && !trusted ? (
        <p className={css.notice}>{t('remoteInvites.trustedHostOff')}</p>
      ) : null}

      {created !== null ? (
        <div className={css.created} role="status">
          <p className={css.createdTitle}>{t('remoteInvites.createdTitle', { name: created.name })}</p>
          <div className={css.createdRow}>
            <code className={css.code}>{created.code}</code>
            <button type="button" className={css.secondary} onClick={() => { void copy(created.code, 'code') }}>
              {copied === 'code' ? t('remoteInvites.copied') : t('remoteInvites.copyCode')}
            </button>
          </div>
          <p className={css.notice}>{t('remoteInvites.createdHint', { time: formatTime(created.expiresAt), uses: scopeLabel(created.scope) })}</p>
          <div className={css.createdRow}>
            <code className={css.link}>{portalUrl()}</code>
            <button type="button" className={css.secondary} onClick={() => { void copy(portalUrl(), 'link') }}>
              {copied === 'link' ? t('remoteInvites.copied') : t('remoteInvites.copyLink')}
            </button>
          </div>
          <p className={css.notice}>{t('remoteInvites.createdCodeOnly')}</p>
        </div>
      ) : null}

      <div className={css.form}>
        <label className={css.field}>
          <span>{t('remoteInvites.name')}</span>
          <input value={name} maxLength={40} placeholder={t('remoteInvites.namePlaceholder')} onChange={event => { setName(event.target.value) }} />
        </label>
        <label className={css.field}>
          <span>{t('remoteInvites.scope')}</span>
          <select value={scope} onChange={event => {
            const next = event.target.value
            setScope(next === 'manage' ? 'manage' : next === 'generate' ? 'generate' : 'read-only')
          }}>
            <option value="read-only">{t('remoteInvites.scopeReadOnly')}</option>
            <option value="generate">{t('remoteInvites.scopeGenerate')}</option>
            <option value="manage">{t('remoteInvites.scopeManage')}</option>
          </select>
        </label>
        <label className={css.field}>
          <span>{t('remoteInvites.ttlHours')}</span>
          <input type="number" min={1} max={720} value={ttlHours} onChange={event => { setTtlHours(event.target.value) }} />
        </label>
        <label className={css.field}>
          <span>{t('remoteInvites.maxUses')}</span>
          <input type="number" min={1} max={20} value={maxUses} onChange={event => { setMaxUses(event.target.value) }} />
        </label>
        <button type="button" className={css.primary} disabled={!trusted || loading || busy} onClick={() => { void create() }}>
          {busy ? t('remoteInvites.creating') : t('remoteInvites.create')}
        </button>
      </div>

      {error !== null ? <p className={css.error} role="alert">{error}</p> : null}

      <div className={css.columns}>
        <div>
          <h4 className={css.sectionTitle}>{t('remoteInvites.invites')}</h4>
          {invites.length === 0 ? <p className={css.empty}>{t('remoteInvites.emptyInvites')}</p> : (
            <ul className={css.list}>
              {invites.map(invite => {
                const status = inviteStatus(invite)
                return (
                  <li key={invite.id} className={css.item}>
                    <div className={css.itemMain}>
                      <span className={css.itemName}>{invite.name}</span>
                      <span className={css.badge}>{t(`remoteInvites.status.${status}`)}</span>
                    </div>
                    <p className={css.itemMeta}>
                      {scopeLabel(invite.scope)}
                      {' · '}{t('remoteInvites.usesValue', { uses: invite.uses, max: invite.maxUses })}
                      {' · '}{t('remoteInvites.expiresAt', { time: formatTime(invite.expiresAt) })}
                    </p>
                    {invite.revokedAt === undefined ? (
                      <button type="button" className={css.textButton} disabled={busy} onClick={() => { void revoke({ inviteId: invite.id }) }}>
                        {t('remoteInvites.revoke')}
                      </button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div>
          <h4 className={css.sectionTitle}>{t('remoteInvites.devices')}</h4>
          {devices.length === 0 ? <p className={css.empty}>{t('remoteInvites.emptyDevices')}</p> : (
            <ul className={css.list}>
              {devices.map((device: RemoteDeviceRecord) => (
                <li key={device.id} className={css.item}>
                  <div className={css.itemMain}>
                    <span className={css.itemName}>{device.name}</span>
                    <span className={css.badge}>{device.revokedAt !== undefined ? t('remoteInvites.status.revoked') : device.expiresAt <= Date.now() ? t('remoteInvites.status.expired') : t('remoteInvites.status.active')}</span>
                  </div>
                  <p className={css.itemMeta}>
                    {scopeLabel(device.scope)}
                    {' · '}{t('remoteInvites.lastSeen', { time: device.lastSeenAt === undefined ? t('remoteInvites.never') : formatTime(device.lastSeenAt) })}
                  </p>
                  {device.revokedAt === undefined ? (
                    <button type="button" className={css.textButton} disabled={busy} onClick={() => { void revoke({ deviceId: device.id }) }}>
                      {t('remoteInvites.revoke')}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className={css.audit}>
        <h4 className={css.sectionTitle}>{t('remoteInvites.audit')}</h4>
        <p className={css.hint}>{t('remoteInvites.auditHint')}</p>
        {audit.length === 0 ? <p className={css.empty}>{t('remoteInvites.emptyAudit')}</p> : (
          <ul className={css.auditList}>
            {audit.map(event => (
              <li key={event.id} className={css.auditItem}>
                <span className={css.auditAction}>{t(auditKey(event.action))}</span>
                <span className={css.auditMeta}>
                  {event.name}
                  {event.actor !== undefined && event.actor !== event.name ? ` · ${event.actor}` : ''}
                  {' · '}{formatTime(event.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
