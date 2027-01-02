import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeCanvasDocuments, canvasPeerColor, canvasPeerInitial } from '../src/canvas-collab.ts'
import { CanvasPresence } from '../src/canvas-presence.ts'
import { CANVAS_API } from '../src/protocol.ts'
import { readFileSync } from 'node:fs'

function doc(overrides = {}) {
  return {
    version: 2,
    id: 'canvas-1',
    title: 'Base',
    revision: 1,
    viewport: { x: 0, y: 0, k: 1 },
    background: 'dots',
    nodes: [
      { id: 'a', type: 'text', title: 'A', x: 0, y: 0, width: 100, height: 100, metadata: { text: 'base' } },
      { id: 'b', type: 'image', title: 'B', x: 50, y: 50, width: 100, height: 100 },
      { id: 'c', type: 'text', title: 'C', x: 90, y: 90, width: 40, height: 40 },
    ],
    connections: [
      { id: 'c1', fromNodeId: 'a', toNodeId: 'b' },
    ],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

test('mergeCanvasDocuments keeps independent local/remote edits, additions and deletions', () => {
  const base = doc()
  const local = doc({
    revision: 2,
    nodes: [
      { ...base.nodes[0], title: 'A-local' },
      { ...base.nodes[1], x: 500, y: 0 },
      { id: 'local-only', type: 'text', title: 'Local', x: 10, y: 10, width: 50, height: 50 },
    ],
  })
  const remote = doc({
    revision: 3,
    updatedAt: 9,
    nodes: [
      { ...base.nodes[0], title: 'A-local', y: 80 },
      { id: 'remote-only', type: 'image', title: 'Remote', x: 20, y: 20, width: 50, height: 50 },
    ],
    connections: [],
  })
  const merged = mergeCanvasDocuments(base, local, remote)
  const byId = new Map(merged.nodes.map(node => [node.id, node]))
  assert.equal(merged.revision, 3)
  assert.equal(merged.updatedAt, 9)
  assert.ok(byId.has('local-only'))
  assert.ok(byId.has('remote-only'))
  // b: edited locally while deleted remotely -> keep local edit.
  assert.equal(byId.get('b').x, 500)
  // c: deleted locally while untouched remotely -> deletion wins.
  assert.equal(byId.has('c'), false)
  assert.equal(byId.get('a').y, 80)
  // c1: removed remotely while untouched locally -> deletion wins.
  assert.equal(merged.connections.length, 0)
})

test('mergeCanvasDocuments merges fields on a node edited on both sides and prefers local on same-field conflicts', () => {
  const base = doc()
  const local = doc({
    revision: 2,
    nodes: [
      { ...base.nodes[0], title: 'Local Title', metadata: { text: 'local text' } },
      { ...base.nodes[1] },
    ],
  })
  const remote = doc({
    revision: 4,
    nodes: [
      { ...base.nodes[0], x: 333, y: 444, metadata: { text: 'remote text' } },
      { ...base.nodes[1] },
    ],
  })
  const merged = mergeCanvasDocuments(base, local, remote)
  const a = merged.nodes.find(node => node.id === 'a')
  assert.equal(a.x, 333)
  assert.equal(a.y, 444)
  assert.equal(a.title, 'Local Title')
  assert.equal(a.metadata.text, 'local text')
})

test('mergeCanvasDocuments applies remote-only and local-only document fields correctly', () => {
  const base = doc()
  const local = doc({ revision: 2, viewport: { x: 10, y: 20, k: 2 } })
  const remote = doc({ revision: 5, title: 'Remote Title', background: 'lines', nodes: base.nodes, connections: base.connections })
  const merged = mergeCanvasDocuments(base, local, remote)
  assert.equal(merged.title, 'Remote Title')
  assert.equal(merged.background, 'lines')
  assert.deepEqual(merged.viewport, { x: 10, y: 20, k: 2 })
  assert.equal(merged.revision, 5)

  const bothChanged = mergeCanvasDocuments(
    base,
    doc({ revision: 2, viewport: { x: 1, y: 1, k: 1 }, background: 'blank' }),
    doc({ revision: 6, viewport: { x: 9, y: 9, k: 1 }, background: 'flow' }),
  )
  assert.deepEqual(bothChanged.viewport, { x: 1, y: 1, k: 1 })
  assert.equal(bothChanged.background, 'blank')
})

test('mergeCanvasDocuments keeps a remote edit when the local side deleted the same node', () => {
  const base = doc()
  const local = doc({ revision: 2, nodes: [base.nodes[0]] })
  const remote = doc({ revision: 3, nodes: [{ ...base.nodes[0] }, { ...base.nodes[1], title: 'B-remote' }] })
  const merged = mergeCanvasDocuments(base, local, remote)
  assert.equal(merged.nodes.some(node => node.id === 'b' && node.title === 'B-remote'), true)
})

test('mergeCanvasDocuments preserves local edit when remote deleted the same node', () => {
  const base = doc()
  const local = doc({ revision: 2, nodes: [{ ...base.nodes[0], title: 'A-edited' }, base.nodes[1]] })
  const remote = doc({ revision: 3, nodes: [base.nodes[1]] })
  const merged = mergeCanvasDocuments(base, local, remote)
  assert.equal(merged.nodes.some(node => node.id === 'a' && node.title === 'A-edited'), true)
  assert.equal(merged.nodes.some(node => node.id === 'b'), true)
})

test('CanvasPresence tracks multiple clients per canvas with heartbeat, TTL and targeted clear', async () => {
  const presence = new CanvasPresence(40)
  const base = doc()
  presence.update({ document: base, selectedIds: ['a'], clientId: 'one', name: 'Alice', color: '#e03131' })
  presence.update({ document: doc({ id: 'canvas-2' }), selectedIds: [], clientId: 'two', name: 'Bob' })
  presence.heartbeat({ clientId: 'one', documentId: 'canvas-1', selectedIds: ['b'], name: 'Alice', color: '#e03131', viewport: { x: 1, y: 2, k: 1 } })
  presence.heartbeat({ clientId: 'one', documentId: 'canvas-1', selectedIds: ['b'], cursor: { x: 120.4, y: 89.6 } })

  assert.equal(presence.read().clientId, 'two')
  const canvas1Peers = presence.list('canvas-1')
  assert.deepEqual(canvas1Peers.map(peer => peer.clientId), ['one'])
  assert.deepEqual(canvas1Peers[0].selectedIds, ['b'])
  assert.deepEqual(canvas1Peers[0].cursor, { x: 120, y: 90 })
  assert.deepEqual(canvas1Peers[0].viewport, { x: 1, y: 2, k: 1 })
  presence.heartbeat({ clientId: 'one', documentId: 'canvas-1', selectedIds: ['b'], cursor: null })
  assert.equal(presence.list('canvas-1')[0].cursor, undefined)
  presence.heartbeat({ clientId: 'one', documentId: 'canvas-1', selectedIds: ['b'], cursor: { x: Number.NaN, y: 1 } })
  assert.equal(presence.list('canvas-1')[0].cursor, undefined)
  assert.equal(presence.list().length, 2)

  presence.clear('one')
  assert.equal(presence.list('canvas-1').length, 0)
  assert.equal(presence.list('canvas-2').length, 1)

  await new Promise(resolve => setTimeout(resolve, 60))
  assert.equal(presence.list().length, 0)
  presence.clear()
  assert.equal(presence.read(), null)
})

test('collaboration UI and route wiring are present', () => {
  const workspace = readFileSync(new URL('../src/client/CanvasWorkspace.tsx', import.meta.url), 'utf8')
  assert.match(workspace, /canvasPeers\(/)
  assert.match(workspace, /canvasHeartbeat\(/)
  assert.match(workspace, /mergeCanvasDocuments\(/)
  assert.match(workspace, /data-canvas-collab/)
  assert.match(workspace, /nodeRemoteSelected/)
  assert.match(workspace, /data-remote-cursor/)
  assert.match(workspace, /collabAvatarFollowing/)
  assert.match(workspace, /cursor: cursorRef\.current/)
  assert.equal(CANVAS_API.presenceList, '/api/dsh-imagegen/canvas/presence/list')
  assert.match(canvasPeerColor('abc'), /^#[0-9a-f]{6}$/i)
  assert.equal(canvasPeerInitial(' alice'), 'A')
  assert.equal(canvasPeerInitial(''), '?')
})
