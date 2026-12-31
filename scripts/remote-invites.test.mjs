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
  revokeRemoteDevice,
  revokeRemoteInvite,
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
