/**
 * Host-persisted remote guest invitations and device credentials.
 *
 * Invite codes and device tokens are high-entropy bearer values. Only their
 * SHA-256 digests are stored; the raw code/token is returned once to the
 * caller. A guest is always bounded by the profile-level trusted-host opt-in
 * in routes.ts, so this store only models invite/device lifecycle.
 */

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import type {
  RemoteInviteAuditAction,
  RemoteInviteAuditEvent,
  RemoteDeviceRecord,
  RemoteInviteCreateInput,
  RemoteInviteOverview,
  RemoteInviteRecord,
  RemoteInviteScope,
} from './protocol.ts'

export const REMOTE_INVITE_COOKIE = 'dsh_imagegen_invite'
export const REMOTE_INVITE_LIMIT = 100
export const REMOTE_DEVICE_LIMIT = 200
export const REMOTE_INVITE_AUDIT_LIMIT = 300
export const REMOTE_INVITE_TTL_HOURS = { min: 1, max: 720, default: 24 } as const
export const REMOTE_INVITE_MAX_USES = { min: 1, max: 20, default: 1 } as const
export const REMOTE_INVITE_DAILY_QUOTA = { min: 0, max: 1000, default: 0 } as const
export const REMOTE_INVITE_TOTAL_QUOTA = { min: 0, max: 10000, default: 0 } as const
export const REMOTE_INVITE_MODEL_LIMIT = 50
export const REMOTE_INVITE_SIZE_LIMIT = 12

interface StoredInvite extends RemoteInviteRecord {
  codeHash: string
}

interface StoredDevice extends RemoteDeviceRecord {
  tokenHash: string
}

interface StoreFile {
  version: 1
  invites: StoredInvite[]
  devices: StoredDevice[]
  audit: RemoteInviteAuditEvent[]
}

interface RedeemedInvite {
  device: RemoteDeviceRecord
  token: string
  invite: RemoteInviteRecord
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_CHARS = 16

export class RemoteInviteError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'RemoteInviteError'
    this.code = code
  }
}

function storeFile(root: string): string { return path.join(root, 'remote-invites.json') }

let pendingMutation: Promise<unknown> = Promise.resolve()
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingMutation.then(operation, operation)
  pendingMutation = next.then(() => undefined, () => undefined)
  return next
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function hashEquals(storedHash: string, value: string): boolean {
  const actual = Buffer.from(sha256(value), 'hex')
  const expected = Buffer.from(storedHash, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/** Encode random bytes as Crockford-style uppercase base32 (unambiguous). */
function base32(bytes: Buffer): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += INVITE_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += INVITE_ALPHABET[(value << (5 - bits)) & 31]
  return output
}

/** Generate a human-friendly code like ABCD-EFGH-IJKL-MNOP. */
export function createInviteCode(): string {
  const raw = base32(randomBytes(10)).slice(0, CODE_CHARS)
  return raw.match(/.{1,4}/g)!.join('-')
}

/** Normalize user input (dashes/spaces/case) for hashing and lookup. */
export function normalizeInviteCode(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase()
}

function emptyStore(): StoreFile {
  return { version: 1, invites: [], devices: [], audit: [] }
}

function isScope(value: unknown): value is RemoteInviteScope {
  return value === 'read-only' || value === 'generate' || value === 'manage'
}

function isAuditAction(value: unknown): value is RemoteInviteAuditAction {
  return value === 'invite-created' || value === 'invite-redeemed' || value === 'invite-revoked'
    || value === 'device-revoked' || value === 'device-denied'
    || value === 'device-paused' || value === 'device-resumed' || value === 'device-updated'
}

/** Normalize an optional allow-list; an empty result means "all models". */
function normalizeModels(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const seen = new Set<string>()
  const models: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const model = item.trim().slice(0, 120)
    if (model === '' || seen.has(model)) continue
    seen.add(model)
    models.push(model)
    if (models.length >= REMOTE_INVITE_MODEL_LIMIT) break
  }
  return models.length > 0 ? models : undefined
}

/** Normalize an optional size allow-list; an empty result means "all sizes". */
function normalizeSizes(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const seen = new Set<string>()
  const sizes: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const size = item.trim().slice(0, 32)
    if (size === '' || seen.has(size)) continue
    seen.add(size)
    sizes.push(size)
    if (sizes.length >= REMOTE_INVITE_SIZE_LIMIT) break
  }
  return sizes.length > 0 ? sizes : undefined
}

/** UTC day key used for deterministic daily quota resets. */
export function remoteInviteDayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10)
}

/** Current UTC-day usage and remaining quota for one device. */
export function remoteDeviceDailyUsage(device: RemoteDeviceRecord, now = Date.now()): { limit: number; used: number; remaining?: number } {
  const limit = device.dailyQuota ?? 0
  const used = device.usageDay === remoteInviteDayKey(now) ? device.usageCount ?? 0 : 0
  return {
    limit,
    used,
    ...limit > 0 ? { remaining: Math.max(0, limit - used) } : {},
  }
}

function readStoredAudit(value: unknown): RemoteInviteAuditEvent | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || !isAuditAction(record.action)
    || typeof record.at !== 'number' || typeof record.name !== 'string') return undefined
  return {
    id: record.id,
    action: record.action,
    at: record.at,
    name: record.name,
    ...typeof record.inviteId === 'string' ? { inviteId: record.inviteId } : {},
    ...typeof record.deviceId === 'string' ? { deviceId: record.deviceId } : {},
    ...typeof record.actor === 'string' ? { actor: record.actor } : {},
  }
}

function readStoredInvite(value: unknown): StoredInvite | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.name !== 'string'
    || !isScope(record.scope) || typeof record.createdAt !== 'number'
    || typeof record.expiresAt !== 'number' || typeof record.maxUses !== 'number'
    || typeof record.uses !== 'number' || typeof record.codeHash !== 'string') return undefined
  const dailyQuota = clampInteger(record.dailyQuota, 0, REMOTE_INVITE_DAILY_QUOTA.min, REMOTE_INVITE_DAILY_QUOTA.max)
  const totalQuota = clampInteger(record.totalQuota, 0, REMOTE_INVITE_TOTAL_QUOTA.min, REMOTE_INVITE_TOTAL_QUOTA.max)
  const sizes = normalizeSizes(record.sizes)
  const models = normalizeModels(record.models)
  return {
    id: record.id,
    name: record.name,
    scope: record.scope,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    maxUses: record.maxUses,
    uses: record.uses,
    codeHash: record.codeHash,
    ...dailyQuota > 0 ? { dailyQuota } : {},
    ...totalQuota > 0 ? { totalQuota } : {},
    ...sizes === undefined ? {} : { sizes },
    ...models === undefined ? {} : { models },
    ...typeof record.revokedAt === 'number' ? { revokedAt: record.revokedAt } : {},
  }
}

function readStoredDevice(value: unknown): StoredDevice | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.inviteId !== 'string'
    || typeof record.name !== 'string' || !isScope(record.scope)
    || typeof record.createdAt !== 'number' || typeof record.expiresAt !== 'number'
    || typeof record.tokenHash !== 'string') return undefined
  const dailyQuota = clampInteger(record.dailyQuota, 0, REMOTE_INVITE_DAILY_QUOTA.min, REMOTE_INVITE_DAILY_QUOTA.max)
  const totalQuota = clampInteger(record.totalQuota, 0, REMOTE_INVITE_TOTAL_QUOTA.min, REMOTE_INVITE_TOTAL_QUOTA.max)
  const sizes = normalizeSizes(record.sizes)
  const models = normalizeModels(record.models)
  const usageDay = typeof record.usageDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(record.usageDay) ? record.usageDay : undefined
  const usageCount = typeof record.usageCount === 'number' && Number.isFinite(record.usageCount) && record.usageCount >= 0
    ? Math.floor(record.usageCount)
    : undefined
  const usageTotal = typeof record.usageTotal === 'number' && Number.isFinite(record.usageTotal) && record.usageTotal >= 0
    ? Math.floor(record.usageTotal)
    : undefined
  return {
    id: record.id,
    inviteId: record.inviteId,
    name: record.name,
    scope: record.scope,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    tokenHash: record.tokenHash,
    ...dailyQuota > 0 ? { dailyQuota } : {},
    ...totalQuota > 0 ? { totalQuota } : {},
    ...sizes === undefined ? {} : { sizes },
    ...models === undefined ? {} : { models },
    ...usageDay === undefined ? {} : { usageDay },
    ...usageCount === undefined ? {} : { usageCount },
    ...usageTotal === undefined ? {} : { usageTotal },
    ...typeof record.lastSeenAt === 'number' ? { lastSeenAt: record.lastSeenAt } : {},
    ...typeof record.revokedAt === 'number' ? { revokedAt: record.revokedAt } : {},
    ...typeof record.pausedAt === 'number' ? { pausedAt: record.pausedAt } : {},
  }
}

async function readStore(root: string): Promise<StoreFile> {
  try {
    const raw: unknown = JSON.parse(await fs.readFile(storeFile(root), 'utf8'))
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return emptyStore()
    const record = raw as Record<string, unknown>
    return {
      version: 1,
      invites: Array.isArray(record.invites)
        ? record.invites.map(readStoredInvite).filter((item): item is StoredInvite => item !== undefined)
        : [],
      devices: Array.isArray(record.devices)
        ? record.devices.map(readStoredDevice).filter((item): item is StoredDevice => item !== undefined)
        : [],
      audit: Array.isArray(record.audit)
        ? record.audit.map(readStoredAudit).filter((item): item is RemoteInviteAuditEvent => item !== undefined)
        : [],
    }
  } catch {
    return emptyStore()
  }
}

function pushAudit(store: StoreFile, action: RemoteInviteAuditAction, now: number, input: {
  inviteId?: string
  deviceId?: string
  name: string
  actor?: string
}): void {
  store.audit = [{
    id: randomUUID(),
    action,
    at: now,
    name: input.name,
    ...input.inviteId === undefined ? {} : { inviteId: input.inviteId },
    ...input.deviceId === undefined ? {} : { deviceId: input.deviceId },
    ...input.actor === undefined ? {} : { actor: input.actor },
  }, ...store.audit].slice(0, REMOTE_INVITE_AUDIT_LIMIT)
}

async function writeStore(root: string, store: StoreFile): Promise<void> {
  await fs.mkdir(root, { recursive: true })
  const target = storeFile(root)
  const temp = `${target}.${randomUUID()}.tmp`
  await fs.writeFile(temp, JSON.stringify(store, null, 2), 'utf8')
  await fs.rename(temp, target)
}

function inviteView(record: StoredInvite): RemoteInviteRecord {
  const { codeHash: _codeHash, ...view } = record
  return view
}

function deviceView(record: StoredDevice): RemoteDeviceRecord {
  const { tokenHash: _tokenHash, ...view } = record
  return view
}

function inviteActive(record: StoredInvite, now: number): boolean {
  return record.revokedAt === undefined && record.expiresAt > now && record.uses < record.maxUses
}

function deviceActive(record: StoredDevice, now: number): boolean {
  return record.revokedAt === undefined && record.pausedAt === undefined && record.expiresAt > now
}

/** Safe public view of every invite and device (never exposes digests). */
export async function listRemoteInvites(root = imageDataRoot()): Promise<RemoteInviteOverview> {
  const store = await readStore(root)
  return {
    trustedHost: false,
    invites: [...store.invites].sort((a, b) => b.createdAt - a.createdAt).map(inviteView),
    devices: [...store.devices].sort((a, b) => b.createdAt - a.createdAt).map(deviceView),
    audit: [...store.audit],
  }
}

function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback
  return Math.min(max, Math.max(min, parsed))
}

/** Create a new invite. The raw code is returned exactly once. */
export async function createRemoteInvite(
  input: RemoteInviteCreateInput = {},
  root = imageDataRoot(),
  now = Date.now(),
): Promise<{ invite: RemoteInviteRecord; code: string; invites: RemoteInviteRecord[] }> {
  const name = (typeof input.name === 'string' ? input.name.trim() : '').slice(0, 40) || '远程访客'
  const scope: RemoteInviteScope = isScope(input.scope) ? input.scope : 'read-only'
  const ttlHours = clampInteger(input.ttlHours, REMOTE_INVITE_TTL_HOURS.default, REMOTE_INVITE_TTL_HOURS.min, REMOTE_INVITE_TTL_HOURS.max)
  const maxUses = clampInteger(input.maxUses, REMOTE_INVITE_MAX_USES.default, REMOTE_INVITE_MAX_USES.min, REMOTE_INVITE_MAX_USES.max)
  const dailyQuota = clampInteger(input.dailyQuota, REMOTE_INVITE_DAILY_QUOTA.default, REMOTE_INVITE_DAILY_QUOTA.min, REMOTE_INVITE_DAILY_QUOTA.max)
  const totalQuota = clampInteger(input.totalQuota, REMOTE_INVITE_TOTAL_QUOTA.default, REMOTE_INVITE_TOTAL_QUOTA.min, REMOTE_INVITE_TOTAL_QUOTA.max)
  const sizes = normalizeSizes(input.sizes)
  const models = normalizeModels(input.models)
  const code = createInviteCode()
  const invite: StoredInvite = {
    id: randomUUID(),
    name,
    scope,
    createdAt: now,
    expiresAt: now + ttlHours * 60 * 60 * 1000,
    maxUses,
    uses: 0,
    codeHash: sha256(normalizeInviteCode(code)),
    ...dailyQuota > 0 ? { dailyQuota } : {},
    ...totalQuota > 0 ? { totalQuota } : {},
    ...sizes === undefined ? {} : { sizes },
    ...models === undefined ? {} : { models },
  }
  return await mutate(async () => {
    const store = await readStore(root)
    store.invites = [invite, ...store.invites].slice(0, REMOTE_INVITE_LIMIT)
    pushAudit(store, 'invite-created', now, { inviteId: invite.id, name })
    await writeStore(root, store)
    return { invite: inviteView(invite), code, invites: store.invites.map(inviteView) }
  })
}

/** Revoke one invite and every device created from it. */
export async function revokeRemoteInvite(id: string, root = imageDataRoot(), now = Date.now()): Promise<RemoteInviteOverview> {
  return await mutate(async () => {
    const store = await readStore(root)
    let changed = false
    for (const invite of store.invites) {
      if (invite.id !== id || invite.revokedAt !== undefined) continue
      invite.revokedAt = now
      changed = true
    }
    for (const device of store.devices) {
      if (device.inviteId !== id || device.revokedAt !== undefined) continue
      device.revokedAt = now
      changed = true
    }
    if (changed) {
      const invite = store.invites.find(item => item.id === id)
      pushAudit(store, 'invite-revoked', now, { inviteId: id, name: invite?.name ?? id })
      await writeStore(root, store)
    }
    return {
      trustedHost: false,
      invites: [...store.invites].sort((a, b) => b.createdAt - a.createdAt).map(inviteView),
      devices: [...store.devices].sort((a, b) => b.createdAt - a.createdAt).map(deviceView),
      audit: [...store.audit],
    }
  })
}

/** Revoke one device without touching its invite. */
export async function revokeRemoteDevice(id: string, root = imageDataRoot(), now = Date.now()): Promise<RemoteInviteOverview> {
  return await mutate(async () => {
    const store = await readStore(root)
    const device = store.devices.find(item => item.id === id)
    if (device !== undefined && device.revokedAt === undefined) {
      device.revokedAt = now
      pushAudit(store, 'device-revoked', now, { deviceId: id, inviteId: device.inviteId, name: device.name })
      await writeStore(root, store)
    }
    return {
      trustedHost: false,
      invites: [...store.invites].sort((a, b) => b.createdAt - a.createdAt).map(inviteView),
      devices: [...store.devices].sort((a, b) => b.createdAt - a.createdAt).map(deviceView),
      audit: [...store.audit],
    }
  })
}

/**
 * Pause/resume one device or override its per-device generation limits.
 * Paused devices keep their history and can be resumed without a new invite.
 */
export async function updateRemoteDevice(
  id: string,
  input: { paused?: boolean; dailyQuota?: number; totalQuota?: number; models?: string[]; sizes?: string[] },
  root = imageDataRoot(),
  now = Date.now(),
  actor?: string,
): Promise<RemoteInviteOverview> {
  return await mutate(async () => {
    const store = await readStore(root)
    const device = store.devices.find(item => item.id === id)
    if (device === undefined) throw new RemoteInviteError('device-not-found', '设备不存在')
    if (device.revokedAt !== undefined) throw new RemoteInviteError('device-revoked', '设备已撤销')
    let changed = false
    if (input.paused === true && device.pausedAt === undefined) {
      device.pausedAt = now
      changed = true
      pushAudit(store, 'device-paused', now, { deviceId: id, inviteId: device.inviteId, name: device.name, ...actor === undefined ? {} : { actor } })
    } else if (input.paused === false && device.pausedAt !== undefined) {
      delete device.pausedAt
      changed = true
      pushAudit(store, 'device-resumed', now, { deviceId: id, inviteId: device.inviteId, name: device.name, ...actor === undefined ? {} : { actor } })
    }
    let quotaChanged = false
    if (input.dailyQuota !== undefined) {
      const dailyQuota = clampInteger(input.dailyQuota, REMOTE_INVITE_DAILY_QUOTA.default, REMOTE_INVITE_DAILY_QUOTA.min, REMOTE_INVITE_DAILY_QUOTA.max)
      if (dailyQuota > 0) {
        if (device.dailyQuota !== dailyQuota) { device.dailyQuota = dailyQuota; quotaChanged = true }
      } else if (device.dailyQuota !== undefined) {
        delete device.dailyQuota
        quotaChanged = true
      }
    }
    if (input.totalQuota !== undefined) {
      const totalQuota = clampInteger(input.totalQuota, REMOTE_INVITE_TOTAL_QUOTA.default, REMOTE_INVITE_TOTAL_QUOTA.min, REMOTE_INVITE_TOTAL_QUOTA.max)
      if (totalQuota > 0) {
        if (device.totalQuota !== totalQuota) { device.totalQuota = totalQuota; quotaChanged = true }
      } else if (device.totalQuota !== undefined) {
        delete device.totalQuota
        quotaChanged = true
      }
    }
    let accessChanged = false
    const invite = store.invites.find(item => item.id === device.inviteId)
    if (input.models !== undefined) {
      const next = normalizeModels(input.models) ?? normalizeModels(invite?.models)
      if (next === undefined) {
        if (device.models !== undefined) { delete device.models; accessChanged = true }
      } else if (device.models === undefined || device.models.length !== next.length || device.models.some((item, index) => item !== next[index])) {
        device.models = [...next]
        accessChanged = true
      }
    }
    if (input.sizes !== undefined) {
      const next = normalizeSizes(input.sizes) ?? normalizeSizes(invite?.sizes)
      if (next === undefined) {
        if (device.sizes !== undefined) { delete device.sizes; accessChanged = true }
      } else if (device.sizes === undefined || device.sizes.length !== next.length || device.sizes.some((item, index) => item !== next[index])) {
        device.sizes = [...next]
        accessChanged = true
      }
    }
    if (quotaChanged || accessChanged) {
      changed = true
      pushAudit(store, 'device-updated', now, { deviceId: id, inviteId: device.inviteId, name: device.name, ...actor === undefined ? {} : { actor } })
    }
    if (changed) await writeStore(root, store)
    return {
      trustedHost: false,
      invites: [...store.invites].sort((a, b) => b.createdAt - a.createdAt).map(inviteView),
      devices: [...store.devices].sort((a, b) => b.createdAt - a.createdAt).map(deviceView),
      audit: [...store.audit],
    }
  })
}

/** Exchange an invite code for a device token. */
export async function redeemRemoteInvite(
  code: string,
  deviceName = '',
  root = imageDataRoot(),
  now = Date.now(),
): Promise<RedeemedInvite> {
  const normalized = normalizeInviteCode(code)
  if (normalized.length !== CODE_CHARS) {
    throw new RemoteInviteError('invite-invalid', '邀请码无效或已过期')
  }
  return await mutate(async () => {
    const store = await readStore(root)
    const invite = store.invites.find(item => hashEquals(item.codeHash, normalized))
    if (invite === undefined || invite.revokedAt !== undefined || invite.expiresAt <= now) {
      throw new RemoteInviteError('invite-invalid', '邀请码无效或已过期')
    }
    if (invite.uses >= invite.maxUses) {
      throw new RemoteInviteError('invite-exhausted', '邀请码使用次数已用完')
    }
    const token = randomBytes(32).toString('hex')
    const name = deviceName.trim().slice(0, 40) || '访客设备'
    const device: StoredDevice = {
      id: randomUUID(),
      inviteId: invite.id,
      name,
      scope: invite.scope,
      createdAt: now,
      expiresAt: invite.expiresAt,
      tokenHash: sha256(token),
      ...invite.dailyQuota === undefined ? {} : { dailyQuota: invite.dailyQuota },
      ...invite.totalQuota === undefined ? {} : { totalQuota: invite.totalQuota },
      ...invite.sizes === undefined ? {} : { sizes: [...invite.sizes] },
      ...invite.models === undefined ? {} : { models: [...invite.models] },
    }
    invite.uses += 1
    store.devices = [device, ...store.devices].slice(0, REMOTE_DEVICE_LIMIT)
    pushAudit(store, 'invite-redeemed', now, { inviteId: invite.id, deviceId: device.id, name: device.name, actor: device.name })
    await writeStore(root, store)
    return { device: deviceView(device), token, invite: inviteView(invite) }
  })
}

/** Verify a `deviceId.token` cookie; returns the active device or undefined. */
export async function verifyRemoteDevice(
  cookieValue: string | undefined,
  root = imageDataRoot(),
  now = Date.now(),
): Promise<{ device: RemoteDeviceRecord; invite: RemoteInviteRecord } | undefined> {
  if (cookieValue === undefined || cookieValue === '') return undefined
  const separator = cookieValue.indexOf('.')
  if (separator <= 0) return undefined
  const deviceId = cookieValue.slice(0, separator)
  const token = cookieValue.slice(separator + 1)
  if (deviceId === '' || token === '') return undefined
  const store = await readStore(root)
  const device = store.devices.find(item => item.id === deviceId)
  if (device === undefined || !deviceActive(device, now) || !hashEquals(device.tokenHash, token)) return undefined
  const invite = store.invites.find(item => item.id === device.inviteId)
  if (invite === undefined || invite.revokedAt !== undefined || invite.expiresAt <= now) return undefined
  if (device.lastSeenAt === undefined || now - device.lastSeenAt > 60_000) {
    await mutate(async () => {
      const current = await readStore(root)
      const target = current.devices.find(item => item.id === device.id)
      if (target !== undefined) {
        target.lastSeenAt = now
        await writeStore(root, current)
      }
    }).catch(() => undefined)
  }
  return { device: deviceView(device), invite: inviteView(invite) }
}

/**
 * Atomically reserve one generation against a device's UTC-day quota.
 * Unlimited devices still record usage so the owner can inspect activity.
 */
export async function reserveRemoteDeviceQuota(
  deviceId: string,
  root = imageDataRoot(),
  now = Date.now(),
): Promise<{
  allowed: boolean
  limit: number
  used: number
  remaining?: number
  period?: 'day' | 'total'
  totalLimit?: number
  totalUsed?: number
  totalRemaining?: number
}> {
  return await mutate(async () => {
    const store = await readStore(root)
    const device = store.devices.find(item => item.id === deviceId)
    if (device === undefined || !deviceActive(device, now)) {
      throw new RemoteInviteError('invite-unauthorized', '请先输入有效邀请码')
    }
    const day = remoteInviteDayKey(now)
    const used = device.usageDay === day ? device.usageCount ?? 0 : 0
    const totalUsed = device.usageTotal ?? 0
    const totalLimit = device.totalQuota ?? 0
    if (totalLimit > 0 && totalUsed >= totalLimit) {
      return { allowed: false, limit: totalLimit, used: totalUsed, remaining: 0, period: 'total' }
    }
    const limit = device.dailyQuota ?? 0
    if (limit > 0 && used >= limit) {
      return { allowed: false, limit, used, remaining: 0, period: 'day' }
    }
    device.usageDay = day
    device.usageCount = used + 1
    device.usageTotal = totalUsed + 1
    await writeStore(root, store)
    return {
      allowed: true,
      limit,
      used: used + 1,
      ...limit > 0 ? { remaining: Math.max(0, limit - (used + 1)) } : {},
      ...totalLimit > 0 ? {
        totalLimit,
        totalUsed: totalUsed + 1,
        totalRemaining: Math.max(0, totalLimit - (totalUsed + 1)),
      } : {},
    }
  })
}

/** Return one reserved generation after the upstream request failed. */
export async function refundRemoteDeviceQuota(
  deviceId: string,
  root = imageDataRoot(),
  now = Date.now(),
): Promise<void> {
  await mutate(async () => {
    const store = await readStore(root)
    const device = store.devices.find(item => item.id === deviceId)
    if (device === undefined) return
    if (device.usageTotal !== undefined) device.usageTotal = Math.max(0, device.usageTotal - 1)
    if (device.usageDay === remoteInviteDayKey(now)) {
      device.usageCount = Math.max(0, (device.usageCount ?? 0) - 1)
    }
    await writeStore(root, store)
  })
}

export function inviteIsActive(invite: RemoteInviteRecord, now = Date.now()): boolean {
  return invite.revokedAt === undefined && invite.expiresAt > now && invite.uses < invite.maxUses
}

export function deviceIsActive(device: RemoteDeviceRecord, now = Date.now()): boolean {
  return device.revokedAt === undefined && device.pausedAt === undefined && device.expiresAt > now
}

/** Test/utility: digest helper for deterministic assertions. */
export function digestSecret(value: string): string {
  return sha256(value)
}
