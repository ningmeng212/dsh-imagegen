import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  AUDIT_DETAIL_MAX,
  AUDIT_FILE,
  AUDIT_MAX_EVENTS,
  appendAuditEvent,
  clearAuditEvents,
  listAuditEvents,
} from '../src/audit-log.ts'

async function tempRoot(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-audit-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  return root
}

test('append and list return newest first with actor and detail', async (t) => {
  const root = await tempRoot(t)
  const first = await appendAuditEvent({ actor: 'local', action: 'settings.mutate', detail: 'ops=2' }, root)
  const second = await appendAuditEvent({ actor: 'gateway', action: 'gateway.image', detail: 'key model=gpt-image-2' }, root)
  assert.ok(first.id !== second.id)
  assert.ok(first.at <= second.at)
  const events = await listAuditEvents(root)
  assert.deepEqual(events.map(event => event.action), ['gateway.image', 'settings.mutate'])
  assert.equal(events[0].actor, 'gateway')
  assert.equal(events[0].detail, 'key model=gpt-image-2')
  assert.equal(events[1].detail, 'ops=2')
  const limited = await listAuditEvents(root, 1)
  assert.equal(limited.length, 1)
  assert.equal(limited[0].action, 'gateway.image')
})

test('detail is truncated and unknown actors fall back to local', async (t) => {
  const root = await tempRoot(t)
  await appendAuditEvent({ actor: 'mystery', action: 'x', detail: 'y'.repeat(AUDIT_DETAIL_MAX * 2) }, root)
  const [event] = await listAuditEvents(root)
  assert.equal(event.actor, 'local')
  assert.equal(event.detail.length, AUDIT_DETAIL_MAX)
})

test('cap drops the oldest entries', async (t) => {
  const root = await tempRoot(t)
  const records = Array.from({ length: AUDIT_MAX_EVENTS }, (_, index) => ({
    id: `old-${index}`,
    at: index,
    actor: 'local',
    action: 'old.action',
  }))
  await fs.writeFile(path.join(root, AUDIT_FILE), JSON.stringify({ version: 1, events: records }), 'utf8')
  await appendAuditEvent({ actor: 'local', action: 'new.action' }, root)
  await appendAuditEvent({ actor: 'local', action: 'newest.action' }, root)
  const events = await listAuditEvents(root)
  assert.equal(events.length, AUDIT_MAX_EVENTS)
  assert.equal(events[0].action, 'newest.action')
  assert.equal(events[events.length - 1].id, 'old-2')
  assert.ok(!events.some(event => event.id === 'old-0' || event.id === 'old-1'))
})

test('clear empties the log and reports the removed count', async (t) => {
  const root = await tempRoot(t)
  await appendAuditEvent({ actor: 'local', action: 'a' }, root)
  await appendAuditEvent({ actor: 'remote', action: 'b' }, root)
  assert.equal(await clearAuditEvents(root), 2)
  assert.deepEqual(await listAuditEvents(root), [])
  assert.equal(await clearAuditEvents(root), 0)
})

test('corrupt or legacy-shaped files never throw', async (t) => {
  const root = await tempRoot(t)
  await fs.writeFile(path.join(root, AUDIT_FILE), '{bad json', 'utf8')
  assert.deepEqual(await listAuditEvents(root), [])
  const legacy = [{ id: 'kept', at: 1, actor: 'remote', action: 'old' }, { bogus: true }]
  await fs.writeFile(path.join(root, AUDIT_FILE), JSON.stringify(legacy), 'utf8')
  const events = await listAuditEvents(root)
  assert.equal(events.length, 1)
  assert.equal(events[0].id, 'kept')
})
