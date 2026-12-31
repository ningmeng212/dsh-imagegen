import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  REMOTE_INVITE_COOKIE,
  createInviteCode,
  createRemoteInvite,
  digestSecret,
  listRemoteInvites,
  normalizeInviteCode,
  redeemRemoteInvite,
  refundRemoteDeviceQuota,
  remoteInviteDayKey,
  reserveRemoteDeviceQuota,
  revokeRemoteDevice,
  revokeRemoteInvite,
  updateRemoteDevice,
  verifyRemoteDevice,
} from '../src/remote-invites.ts'

async function tempRoot() {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'imagegen-invites-'))
}

test('invite code is grouped, unambiguous, and normalizes user input', () => {
  const code = createInviteCode()
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
  assert.equal(normalizeInviteCode(` ${code.toLowerCase().replaceAll('-', ' ')} `), code.replaceAll('-', ''))
})

test('redeem issues a device token and never persists raw secrets', async () => {
  const root = await tempRoot()
  const now = 1_700_000_000_000
  const created = await createRemoteInvite({ name: '手机访客', scope: 'generate', ttlHours: 2, maxUses: 1 }, root, now)
  assert.equal(created.invite.name, '手机访客')
  assert.equal(created.invite.scope, 'generate')
  assert.equal(created.invite.uses, 0)

  const redeemed = await redeemRemoteInvite(created.code.toLowerCase(), '邀请设备', root, now + 1000)
  assert.equal(redeemed.device.scope, 'generate')
  assert.equal(redeemed.device.name, '邀请设备')
  assert.equal(redeemed.invite.uses, 1)
  assert.ok(redeemed.token.length >= 32)

  const raw = await fs.readFile(path.join(root, 'remote-invites.json'), 'utf8')
  assert.ok(!raw.includes(created.code.replaceAll('-', '')))
  assert.ok(!raw.includes(redeemed.token))
  assert.ok(raw.includes(digestSecret(normalizeInviteCode(created.code))))

  const verified = await verifyRemoteDevice(`${redeemed.device.id}.${redeemed.token}`, root, now + 2000)
  assert.equal(verified?.device.id, redeemed.device.id)
  assert.equal(await verifyRemoteDevice(`${redeemed.device.id}.wrong-token`, root, now + 2000), undefined)

  const listed = await listRemoteInvites(root)
  assert.equal(listed.invites.length, 1)
  assert.equal(listed.devices.length, 1)
  assert.equal('codeHash' in listed.invites[0], false)
  assert.equal('tokenHash' in listed.devices[0], false)
})

test('invite limits, expiry, and revocation are enforced', async () => {
  const root = await tempRoot()
  const now = 1_700_000_000_000
  const created = await createRemoteInvite({ name: '一次性', scope: 'read-only', ttlHours: 1, maxUses: 1 }, root, now)
  await redeemRemoteInvite(created.code, 'A', root, now + 10)
  await assert.rejects(() => redeemRemoteInvite(created.code, 'B', root, now + 20), error => error.code === 'invite-exhausted')

  const expired = await createRemoteInvite({ name: '过期', scope: 'read-only', ttlHours: 1, maxUses: 2 }, root, now)
  await assert.rejects(() => redeemRemoteInvite(expired.code, 'C', root, now + 3_600_001), error => error.code === 'invite-invalid')
  await assert.rejects(() => redeemRemoteInvite('BAD-CODE', 'D', root, now), error => error.code === 'invite-invalid')

  const left = await createRemoteInvite({ name: '可撤销', scope: 'read-only', ttlHours: 1, maxUses: 2 }, root, now)
  const device = await redeemRemoteInvite(left.code, 'E', root, now + 30)
  assert.ok(await verifyRemoteDevice(`${device.device.id}.${device.token}`, root, now + 40) !== undefined)
  await revokeRemoteDevice(device.device.id, root, now + 50)
  assert.equal(await verifyRemoteDevice(`${device.device.id}.${device.token}`, root, now + 60), undefined)

  const target = await createRemoteInvite({ name: '整单撤销', scope: 'generate', ttlHours: 2, maxUses: 2 }, root, now)
  const both = await redeemRemoteInvite(target.code, 'F', root, now + 100)
  await revokeRemoteInvite(target.invite.id, root, now + 200)
  assert.equal(await verifyRemoteDevice(`${both.device.id}.${both.token}`, root, now + 300), undefined)
  const listed = await listRemoteInvites(root)
  assert.ok(listed.invites.filter(item => item.name === '整单撤销').every(item => item.revokedAt === now + 200))
})

test('corrupt or missing store reads as empty and the cookie constant is stable', async () => {
  const root = await tempRoot()
  await fs.writeFile(path.join(root, 'remote-invites.json'), '{broken', 'utf8')
  assert.deepEqual(await listRemoteInvites(root), { trustedHost: false, invites: [], devices: [], audit: [] })
  assert.equal(REMOTE_INVITE_COOKIE, 'dsh_imagegen_invite')
})

test('daily quota and model allow-list are inherited, reserved, refunded, and reset by UTC day', async () => {
  const root = await tempRoot()
  const now = Date.UTC(2026, 0, 15, 10, 0, 0)
  const created = await createRemoteInvite({
    name: '限量设备', scope: 'generate', ttlHours: 48, maxUses: 1,
    dailyQuota: 2, models: ['model-a', 'model-b', 'model-a'],
  }, root, now)
  assert.equal(created.invite.dailyQuota, 2)
  assert.deepEqual(created.invite.models, ['model-a', 'model-b'])

  const redeemed = await redeemRemoteInvite(created.code, '限量终端', root, now + 1000)
  assert.equal(redeemed.device.dailyQuota, 2)
  assert.deepEqual(redeemed.device.models, ['model-a', 'model-b'])
  assert.equal(remoteInviteDayKey(now), '2026-01-15')

  const first = await reserveRemoteDeviceQuota(redeemed.device.id, root, now + 2000)
  assert.deepEqual(first, { allowed: true, limit: 2, used: 1, remaining: 1 })
  const second = await reserveRemoteDeviceQuota(redeemed.device.id, root, now + 3000)
  assert.deepEqual(second, { allowed: true, limit: 2, used: 2, remaining: 0 })
  const blocked = await reserveRemoteDeviceQuota(redeemed.device.id, root, now + 4000)
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.used, 2)

  await refundRemoteDeviceQuota(redeemed.device.id, root, now + 5000)
  const refunded = await reserveRemoteDeviceQuota(redeemed.device.id, root, now + 6000)
  assert.equal(refunded.allowed, true)
  assert.equal(refunded.used, 2)

  const nextDay = now + 24 * 60 * 60 * 1000
  const reset = await reserveRemoteDeviceQuota(redeemed.device.id, root, nextDay)
  assert.deepEqual(reset, { allowed: true, limit: 2, used: 1, remaining: 1 })

  const listed = await listRemoteInvites(root)
  assert.equal(listed.invites[0].dailyQuota, 2)
  assert.deepEqual(listed.devices[0].models, ['model-a', 'model-b'])

  const unlimited = await createRemoteInvite({ name: '不限', scope: 'generate', ttlHours: 1, maxUses: 1 }, root, now)
  assert.equal(unlimited.invite.dailyQuota, undefined)
  assert.equal(unlimited.invite.models, undefined)
  const unlimitedDevice = await redeemRemoteInvite(unlimited.code, '不限设备', root, now + 10)
  const free = await reserveRemoteDeviceQuota(unlimitedDevice.device.id, root, now + 20)
  assert.equal(free.allowed, true)
  assert.equal(free.limit, 0)
  assert.equal('remaining' in free, false)
})

test('total quota and size allow-list are inherited and enforced across UTC days', async () => {
  const root = await tempRoot()
  const now = Date.UTC(2026, 0, 15, 10, 0, 0)
  const created = await createRemoteInvite({
    name: '总次数设备', scope: 'generate', ttlHours: 48, maxUses: 1,
    totalQuota: 2, sizes: ['1:1', '16:9', '1:1', 'bad'],
  }, root, now)
  assert.equal(created.invite.totalQuota, 2)
  assert.deepEqual(created.invite.sizes, ['1:1', '16:9', 'bad'])

  const redeemed = await redeemRemoteInvite(created.code, '总次数终端', root, now + 1000)
  assert.equal(redeemed.device.totalQuota, 2)
  assert.deepEqual(redeemed.device.sizes, ['1:1', '16:9', 'bad'])

  const first = await reserveRemoteDeviceQuota(redeemed.device.id, root, now + 2000)
  assert.deepEqual(first, { allowed: true, limit: 0, used: 1, totalLimit: 2, totalUsed: 1, totalRemaining: 1 })
  const second = await reserveRemoteDeviceQuota(redeemed.device.id, root, now + 3000)
  assert.deepEqual(second, { allowed: true, limit: 0, used: 2, totalLimit: 2, totalUsed: 2, totalRemaining: 0 })
  const blocked = await reserveRemoteDeviceQuota(redeemed.device.id, root, now + 4000)
  assert.deepEqual(blocked, { allowed: false, limit: 2, used: 2, remaining: 0, period: 'total' })

  // A failure after midnight refunds lifetime usage even though the UTC-day bucket changed.
  const nextDay = now + 24 * 60 * 60 * 1000
  await refundRemoteDeviceQuota(redeemed.device.id, root, nextDay)
  const resumed = await reserveRemoteDeviceQuota(redeemed.device.id, root, nextDay + 1000)
  assert.deepEqual(resumed, { allowed: true, limit: 0, used: 1, totalLimit: 2, totalUsed: 2, totalRemaining: 0 })
  const finalBlocked = await reserveRemoteDeviceQuota(redeemed.device.id, root, nextDay + 2000)
  assert.equal(finalBlocked.allowed, false)
  assert.equal(finalBlocked.period, 'total')

  const listed = await listRemoteInvites(root)
  assert.equal(listed.devices[0].usageTotal, 2)
  assert.deepEqual(listed.devices[0].sizes, ['1:1', '16:9', 'bad'])
})

test('devices can be paused, resumed, and given per-device limit overrides', async () => {
  const root = await tempRoot()
  const now = Date.UTC(2026, 0, 15, 10, 0, 0)
  const created = await createRemoteInvite({
    name: '可控设备', scope: 'generate', ttlHours: 48, maxUses: 1,
    dailyQuota: 1, totalQuota: 1, models: ['invite-model'], sizes: ['1:1'],
  }, root, now)
  const redeemed = await redeemRemoteInvite(created.code, '受控终端', root, now + 1000)
  const id = redeemed.device.id
  const cookie = `${id}.${redeemed.token}`

  const paused = await updateRemoteDevice(id, { paused: true }, root, now + 2000)
  assert.equal(paused.devices.find(device => device.id === id)?.pausedAt, now + 2000)
  assert.equal(await verifyRemoteDevice(cookie, root, now + 3000), undefined)
  await assert.rejects(() => reserveRemoteDeviceQuota(id, root, now + 3500), error => error.code === 'invite-unauthorized')

  const resumed = await updateRemoteDevice(id, { paused: false, dailyQuota: 3, totalQuota: 5 }, root, now + 4000)
  const updated = resumed.devices.find(device => device.id === id)
  assert.equal(updated?.pausedAt, undefined)
  assert.equal(updated?.dailyQuota, 3)
  assert.equal(updated?.totalQuota, 5)
  assert.ok(await verifyRemoteDevice(cookie, root, now + 5000) !== undefined)
  const first = await reserveRemoteDeviceQuota(id, root, now + 6000)
  assert.deepEqual(first, { allowed: true, limit: 3, used: 1, remaining: 2, totalLimit: 5, totalUsed: 1, totalRemaining: 4 })

  const scoped = await updateRemoteDevice(id, { models: ['device-model', 'device-model'], sizes: ['16:9', '1:1'] }, root, now + 6500)
  const scopedDevice = scoped.devices.find(device => device.id === id)
  assert.deepEqual(scopedDevice?.models, ['device-model'])
  assert.deepEqual(scopedDevice?.sizes, ['16:9', '1:1'])

  const cleared = await updateRemoteDevice(id, { dailyQuota: 0, totalQuota: 0, models: [], sizes: [] }, root, now + 7000)
  const unlimited = cleared.devices.find(device => device.id === id)
  assert.equal(unlimited?.dailyQuota, undefined)
  assert.equal(unlimited?.totalQuota, undefined)
  assert.deepEqual(unlimited?.models, ['invite-model'])
  assert.deepEqual(unlimited?.sizes, ['1:1'])
  assert.ok(cleared.audit.some(event => event.action === 'device-paused'))
  assert.ok(cleared.audit.some(event => event.action === 'device-resumed'))
  assert.ok(cleared.audit.some(event => event.action === 'device-updated'))

  await assert.rejects(() => updateRemoteDevice('missing', { paused: true }, root, now), error => error.code === 'device-not-found')
})
