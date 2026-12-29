import test from 'node:test'
import assert from 'node:assert/strict'
import { ecommerceProjectEntries, fullEcommerceProjectGroup, historyGroupHasVersions } from '../src/client/ecommerce-history.ts'

const entries = [
  { id: 'v2-main', workflow: 'ecommerce', projectId: 'p2', model: 'm1' },
  { id: 'v1-main', workflow: 'ecommerce', projectId: 'p1', model: 'm1' },
  { id: 'v1-pack', workflow: 'ecommerce', projectId: 'p1', model: 'm2' },
  { id: 'v1-detail', workflow: 'ecommerce', projectId: 'p1', model: 'm1' },
  { id: 'normal', model: 'm1' },
]

test('finds every entry of a product set and ignores other projects', () => {
  assert.deepEqual(ecommerceProjectEntries(entries, 'p1').map(entry => entry.id), ['v1-main', 'v1-pack', 'v1-detail'])
})

test('product sets are not treated as history versions', () => {
  assert.equal(historyGroupHasVersions({ kind: 'project', entries: [1, 2, 3, 4, 5, 6] }), false)
  assert.equal(historyGroupHasVersions({ kind: 'thread', entries: [1, 2] }), true)
  assert.equal(historyGroupHasVersions({ kind: 'single', entries: [1] }), false)
})

test('viewing one row of an old product set widens to the full set', () => {
  const group = { key: 'project:p1', kind: 'project', entries: [entries[1]], models: ['m1'] }
  const full = fullEcommerceProjectGroup(group, entries)
  assert.deepEqual(full.entries.map(entry => entry.id), ['v1-main', 'v1-pack', 'v1-detail'])
  assert.deepEqual(full.models, ['m1', 'm2'])
})

test('a product group with no project id or no matching rows stays unchanged', () => {
  const group = { key: 'single:x', kind: 'single', entries: [{ id: 'x', model: 'm1' }], models: ['m1'] }
  assert.deepEqual(fullEcommerceProjectGroup(group, entries), group)
  const missing = { key: 'project:p9', kind: 'project', entries: [{ id: 'x', workflow: 'ecommerce', projectId: 'p9', model: 'm1' }], models: ['m1'] }
  assert.deepEqual(fullEcommerceProjectGroup(missing, entries), missing)
})
