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
import { downloadBlob } from './result-board.ts'
import { inviteUsageCsv } from './invite-usage.ts'
import { invitePortalUrl, normalizePublicBaseUrl } from './public-base-url.ts'
import css from './remote-invite-panel.module.css'

export interface RemoteInvitePanelProps {
  api: ImageGenApi
  /** Optional public reverse-proxy/tunnel base used for the shareable portal link. */
  publicBaseUrl?: string
}

interface CreatedInvite {
  code: string
  name: string
  scope: RemoteInviteScope
  expiresAt: number
  dailyQuota?: number
  totalQuota?: number
  sizes?: string[]
  models?: string[]
}

const PORTAL_SIZES = ['auto', '1:1', '3:4', '4:3', '9:16', '2:3', '3:2', '16:9', '21:9'] as const

function inviteStatus(invite: RemoteInviteRecord, now = Date.now()): 'active' | 'used' | 'expired' | 'revoked' {
  if (invite.revokedAt !== undefined) return 'revoked'
  if (invite.expiresAt <= now) return 'expired'
  if (invite.uses >= invite.maxUses) return 'used'
  return 'active'
}

function formatTime(value: number): string {
  try { return new Date(value).toLocaleString() } catch { return String(value) }
}

function auditKey(action: RemoteInviteAuditAction):
  | 'remoteInvites.audit.invite-created' | 'remoteInvites.audit.invite-redeemed' | 'remoteInvites.audit.invite-revoked'
  | 'remoteInvites.audit.device-revoked' | 'remoteInvites.audit.device-denied'
  | 'remoteInvites.audit.device-paused' | 'remoteInvites.audit.device-resumed' | 'remoteInvites.audit.device-updated' {
  switch (action) {
    case 'invite-created': return 'remoteInvites.audit.invite-created'
    case 'invite-redeemed': return 'remoteInvites.audit.invite-redeemed'
    case 'invite-revoked': return 'remoteInvites.audit.invite-revoked'
    case 'device-revoked': return 'remoteInvites.audit.device-revoked'
    case 'device-denied': return 'remoteInvites.audit.device-denied'
    case 'device-paused': return 'remoteInvites.audit.device-paused'
    case 'device-resumed': return 'remoteInvites.audit.device-resumed'
    case 'device-updated': return 'remoteInvites.audit.device-updated'
  }
}

export function RemoteInvitePanel({ api, publicBaseUrl }: RemoteInvitePanelProps) {
  useImageGenLanguageTick()
  const t = tt
  const portalLink = invitePortalUrl(publicBaseUrl, typeof window === 'undefined' ? '' : window.location.origin)
  const [overview, setOverview] = useState<RemoteInviteOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [scope, setScope] = useState<RemoteInviteScope>('read-only')
  const [ttlHours, setTtlHours] = useState('24')
  const [maxUses, setMaxUses] = useState('1')
  const [dailyQuota, setDailyQuota] = useState('0')
  const [totalQuota, setTotalQuota] = useState('0')
  const [sizes, setSizes] = useState('')
  const [models, setModels] = useState('')
  const [created, setCreated] = useState<CreatedInvite | null>(null)
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const [editingDevice, setEditingDevice] = useState<{ id: string; daily: string; total: string; models: string; sizes: string } | null>(null)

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
    const quota = Number(dailyQuota)
    const total = Number(totalQuota)
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 720) {
      setError(t('remoteInvites.ttlInvalid'))
      return
    }
    if (!Number.isInteger(uses) || uses < 1 || uses > 20) {
      setError(t('remoteInvites.usesInvalid'))
      return
    }
    if (!Number.isInteger(quota) || quota < 0 || quota > 1000) {
      setError(t('remoteInvites.dailyQuotaInvalid'))
      return
    }
    if (!Number.isInteger(total) || total < 0 || total > 10000) {
      setError(t('remoteInvites.totalQuotaInvalid'))
      return
    }
    const sizeList = [...new Set(sizes.split(/[,\n，]+/).map(item => item.trim()).filter(item => item !== ''))]
    if (sizeList.some(item => !(PORTAL_SIZES as readonly string[]).includes(item))) {
      setError(t('remoteInvites.sizesInvalid'))
      return
    }
    const modelList = [...new Set(models.split(/[,\n，]+/).map(item => item.trim()).filter(item => item !== ''))].slice(0, 50)
    setBusy(true)
    setError(null)
    try {
      const result = await api.remoteInviteCreate({
        name: name.trim(),
        scope,
        ttlHours: ttl,
        maxUses: uses,
        dailyQuota: quota,
        totalQuota: total,
        ...sizeList.length > 0 ? { sizes: sizeList } : {},
        ...modelList.length > 0 ? { models: modelList } : {},
      })
      setOverview(result.overview)
      setCreated({
        code: result.code,
        name: result.invite.name,
        scope: result.invite.scope,
        expiresAt: result.invite.expiresAt,
        ...result.invite.dailyQuota === undefined ? {} : { dailyQuota: result.invite.dailyQuota },
        ...result.invite.totalQuota === undefined ? {} : { totalQuota: result.invite.totalQuota },
        ...result.invite.sizes === undefined ? {} : { sizes: result.invite.sizes },
        ...result.invite.models === undefined ? {} : { models: result.invite.models },
      })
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

  const updateDevice = async (
    deviceId: string,
    patch: { paused?: boolean; dailyQuota?: number; totalQuota?: number; models?: string[]; sizes?: string[] },
  ): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setOverview(await api.remoteInviteUpdateDevice({ deviceId, ...patch }))
      setEditingDevice(null)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const saveDeviceLimits = async (): Promise<void> => {
    if (editingDevice === null) return
    const daily = Number(editingDevice.daily)
    const total = Number(editingDevice.total)
    if (!Number.isInteger(daily) || daily < 0 || daily > 1000) {
      setError(t('remoteInvites.dailyQuotaInvalid'))
      return
    }
    if (!Number.isInteger(total) || total < 0 || total > 10000) {
      setError(t('remoteInvites.totalQuotaInvalid'))
      return
    }
    const sizeList = [...new Set(editingDevice.sizes.split(/[,\n，]+/).map(item => item.trim()).filter(item => item !== ''))]
    if (sizeList.some(item => !(PORTAL_SIZES as readonly string[]).includes(item))) {
      setError(t('remoteInvites.sizesInvalid'))
      return
    }
    const modelList = [...new Set(editingDevice.models.split(/[,\n，]+/).map(item => item.trim()).filter(item => item !== ''))].slice(0, 50)
    await updateDevice(editingDevice.id, { dailyQuota: daily, totalQuota: total, models: modelList, sizes: sizeList })
  }

  const invites = overview?.invites ?? []
  const devices = overview?.devices ?? []
  const audit: RemoteInviteAuditEvent[] = overview?.audit ?? []
  const trusted = overview?.trustedHost === true
  const scopeLabel = (value: RemoteInviteScope): string => value === 'manage'
    ? t('remoteInvites.scopeManage')
    : value === 'generate' ? t('remoteInvites.scopeGenerate') : t('remoteInvites.scopeReadOnly')
  const quotaLabel = (value: number | undefined): string =>
    value !== undefined && value > 0
      ? t('remoteInvites.quotaValue', { quota: value })
      : t('remoteInvites.quotaUnlimited')
  const totalQuotaLabel = (value: number | undefined): string =>
    value !== undefined && value > 0
      ? t('remoteInvites.totalQuotaValue', { quota: value })
      : t('remoteInvites.totalQuotaUnlimited')
  const sizesLabel = (value: string[] | undefined): string =>
    value !== undefined && value.length > 0
      ? t('remoteInvites.sizesValue', { sizes: value.join(', ') })
      : t('remoteInvites.allSizes')
  const modelsLabel = (value: string[] | undefined): string =>
    value !== undefined && value.length > 0
      ? t('remoteInvites.modelsValue', { models: value.join(', ') })
      : t('remoteInvites.allModels')
  const today = new Date().toISOString().slice(0, 10)

  const exportUsage = (): void => {
    try {
      downloadBlob(
        new Blob([inviteUsageCsv(devices, Date.now())], { type: 'text/csv;charset=utf-8' }),
        `dsh-imagegen-invite-usage-${today}.csv`,
      )
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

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
          <p className={css.notice}>
            {quotaLabel(created.dailyQuota)}{' · '}{totalQuotaLabel(created.totalQuota)}{' · '}{sizesLabel(created.sizes)}{' · '}{modelsLabel(created.models)}
          </p>
          <div className={css.createdRow}>
            <code className={css.link}>{portalLink}</code>
            <button type="button" className={css.secondary} onClick={() => { void copy(portalLink, 'link') }}>
              {copied === 'link' ? t('remoteInvites.copied') : t('remoteInvites.copyLink')}
            </button>
          </div>
          {normalizePublicBaseUrl(publicBaseUrl) === '' ? <p className={css.notice}>{t('remoteInvites.linkHint')}</p> : null}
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
        <label className={css.field}>
          <span>{t('remoteInvites.dailyQuota')}</span>
          <input type="number" min={0} max={1000} value={dailyQuota} onChange={event => { setDailyQuota(event.target.value) }} />
          <small>{t('remoteInvites.dailyQuotaHint')}</small>
        </label>
        <label className={css.field}>
          <span>{t('remoteInvites.totalQuota')}</span>
          <input type="number" min={0} max={10000} value={totalQuota} onChange={event => { setTotalQuota(event.target.value) }} />
          <small>{t('remoteInvites.totalQuotaHint')}</small>
        </label>
        <label className={css.field}>
          <span>{t('remoteInvites.sizes')}</span>
          <input value={sizes} placeholder={t('remoteInvites.sizesPlaceholder')} onChange={event => { setSizes(event.target.value) }} />
        </label>
        <label className={css.field}>
          <span>{t('remoteInvites.models')}</span>
          <input value={models} placeholder={t('remoteInvites.modelsPlaceholder')} onChange={event => { setModels(event.target.value) }} />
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
                      {' · '}{quotaLabel(invite.dailyQuota)}
                      {' · '}{totalQuotaLabel(invite.totalQuota)}
                      {' · '}{sizesLabel(invite.sizes)}
                      {' · '}{modelsLabel(invite.models)}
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
              {devices.map((device: RemoteDeviceRecord) => {
                const usedToday = device.usageDay === today ? device.usageCount ?? 0 : 0
                const limit = device.dailyQuota ?? 0
                const status = device.revokedAt !== undefined ? 'revoked'
                  : device.expiresAt <= Date.now() ? 'expired'
                    : device.pausedAt !== undefined ? 'paused' : 'active'
                return (
                <li key={device.id} className={css.item}>
                  <div className={css.itemMain}>
                    <span className={css.itemName}>{device.name}</span>
                    <span className={css.badge}>{t(`remoteInvites.status.${status}`)}</span>
                  </div>
                  <p className={css.itemMeta}>
                    {scopeLabel(device.scope)}
                    {' · '}{quotaLabel(device.dailyQuota)}
                    {' · '}{t('remoteInvites.usedToday', { used: usedToday })}
                    {limit > 0 ? ` · ${t('remoteInvites.remainingToday', { remaining: Math.max(0, limit - usedToday) })}` : ''}
                    {' · '}{totalQuotaLabel(device.totalQuota)}
                    {' · '}{t('remoteInvites.usedTotal', { used: device.usageTotal ?? 0 })}
                    {device.totalQuota !== undefined && device.totalQuota > 0 ? ` · ${t('remoteInvites.remainingTotal', { remaining: Math.max(0, device.totalQuota - (device.usageTotal ?? 0)) })}` : ''}
                    {' · '}{sizesLabel(device.sizes)}
                    {' · '}{modelsLabel(device.models)}
                    {' · '}{t('remoteInvites.lastSeen', { time: device.lastSeenAt === undefined ? t('remoteInvites.never') : formatTime(device.lastSeenAt) })}
                  </p>
                  {device.revokedAt === undefined ? (
                    <div className={css.deviceActions}>
                      <button type="button" className={css.secondary} disabled={busy}
                        onClick={() => { void updateDevice(device.id, { paused: device.pausedAt === undefined }) }}>
                        {device.pausedAt === undefined ? t('remoteInvites.pause') : t('remoteInvites.resume')}
                      </button>
                      <button type="button" className={css.secondary} disabled={busy}
                        onClick={() => { setEditingDevice({
                          id: device.id,
                          daily: String(device.dailyQuota ?? 0),
                          total: String(device.totalQuota ?? 0),
                          models: (device.models ?? []).join(', '),
                          sizes: (device.sizes ?? []).join(', '),
                        }) }}>
                        {t('remoteInvites.configure')}
                      </button>
                      <button type="button" className={css.textButton} disabled={busy} onClick={() => { void revoke({ deviceId: device.id }) }}>
                        {t('remoteInvites.revoke')}
                      </button>
                    </div>
                  ) : null}
                  {editingDevice !== null && editingDevice.id === device.id ? (
                    <div className={css.deviceEditor}>
                      <label className={css.field}>
                        {t('remoteInvites.deviceDailyLimit')}
                        <input type="number" min={0} max={1000} value={editingDevice.daily}
                          onChange={event => { setEditingDevice({ ...editingDevice, daily: event.target.value }) }} />
                      </label>
                      <label className={css.field}>
                        {t('remoteInvites.deviceTotalLimit')}
                        <input type="number" min={0} max={10000} value={editingDevice.total}
                          onChange={event => { setEditingDevice({ ...editingDevice, total: event.target.value }) }} />
                      </label>
                      <label className={css.field}>
                        {t('remoteInvites.deviceModels')}
                        <input value={editingDevice.models} placeholder={t('remoteInvites.deviceModelsPlaceholder')}
                          onChange={event => { setEditingDevice({ ...editingDevice, models: event.target.value }) }} />
                      </label>
                      <label className={css.field}>
                        {t('remoteInvites.deviceSizes')}
                        <input value={editingDevice.sizes} placeholder={t('remoteInvites.deviceSizesPlaceholder')}
                          onChange={event => { setEditingDevice({ ...editingDevice, sizes: event.target.value }) }} />
                      </label>
                      <div className={css.deviceActions}>
                        <button type="button" className={css.primary} disabled={busy} onClick={() => { void saveDeviceLimits() }}>
                          {t('remoteInvites.saveLimits')}
                        </button>
                        <button type="button" className={css.secondary} disabled={busy} onClick={() => { setEditingDevice(null) }}>
                          {t('remoteInvites.cancel')}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <div className={css.audit}>
        <div className={css.itemMain}>
          <h4 className={css.sectionTitle}>{t('remoteInvites.audit')}</h4>
          <button type="button" className={css.secondary} disabled={devices.length === 0} onClick={exportUsage}>
            {t('remoteInvites.exportUsage')}
          </button>
        </div>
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
