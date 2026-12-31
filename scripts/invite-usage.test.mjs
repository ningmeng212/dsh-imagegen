import assert from 'node:assert/strict'
import test from 'node:test'
import { inviteUsageCsv } from '../src/client/invite-usage.ts'

const now = Date.UTC(2026, 0, 15, 12, 0, 0)
const devices = [
  {
    id: 'd1', inviteId: 'i1', name: '客厅, "平板"', scope: 'generate', createdAt: now - 1000, expiresAt: now + 3600_000,
    dailyQuota: 2, totalQuota: 10, sizes: ['1:1', '16:9'], models: ['model-a'], usageDay: '2026-01-15', usageCount: 1, usageTotal: 3,
    lastSeenAt: now - 5000,
  },
  {
    id: 'd2', inviteId: 'i2', name: '只读设备', scope: 'read-only', createdAt: now - 2000, expiresAt: now - 1,
  },
]

test('invite usage CSV exports counters, limits, and escaped names', () => {
  const csv = inviteUsageCsv(devices, now)
  assert.ok(csv.startsWith('\uFEFFdevice,scope,status,daily_quota,today_used,today_remaining,total_quota,total_used,total_remaining,sizes,models,expires_at,last_seen_at\r\n'))
  const lines = csv.trimEnd().split('\r\n')
  assert.equal(lines.length, 3)
  assert.ok(lines[1].startsWith('"客厅, ""平板""",generate,active,2,1,1,10,3,7,1:1;16:9,model-a,'))
  assert.ok(lines[1].endsWith(`2026-01-15T13:00:00.000Z,${new Date(now - 5000).toISOString()}`))
  assert.ok(lines[2].startsWith('只读设备,read-only,expired,,0,,,0,,,,'))
})

test('invite usage CSV handles no devices and no usage', () => {
  const csv = inviteUsageCsv([], now)
  assert.equal(csv.trimEnd().split('\r\n').length, 1)
  const [line] = inviteUsageCsv([{ id: 'd', inviteId: 'i', name: '新设备', scope: 'manage', createdAt: now, expiresAt: now + 1000 }], now).trimEnd().split('\r\n').slice(1)
  assert.ok(line.startsWith('新设备,manage,active,,0,,,0,,,,'))
})

test('invite usage CSV marks paused devices', () => {
  const csv = inviteUsageCsv([{
    id: 'd3', inviteId: 'i3', name: '暂停设备', scope: 'generate', createdAt: now - 1000,
    expiresAt: now + 3600_000, pausedAt: now - 500,
  }], now)
  const [, line] = csv.trimEnd().split('\r\n')
  assert.ok(line.startsWith('暂停设备,generate,paused,'))
})
