import test from 'node:test'
import assert from 'node:assert/strict'
import { filterCommandPalette, firstEnabledCommand, moveCommandIndex, normalizeCommandQuery } from '../src/client/command-palette.ts'

const items = [
  { id: 'text', group: 'Navigate', label: 'Text to image', keywords: 'generate create', run: () => {} },
  { id: 'gallery', group: 'Navigate', label: 'Gallery', keywords: 'assets images', run: () => {} },
  { id: 'stats', group: 'Open', label: 'Generation stats', keywords: 'leaderboard', disabled: true, run: () => {} },
  { id: 'privacy', group: 'Toggle', label: 'Privacy mode', keywords: 'hide show', run: () => {} },
]

test('normalizes query spacing and case', () => {
  assert.equal(normalizeCommandQuery('  Text   IMAGE  '), 'text image')
})

test('filters by group, label, keywords and requires every term', () => {
  assert.deepEqual(filterCommandPalette(items, 'privacy').map(item => item.id), ['privacy'])
  assert.deepEqual(filterCommandPalette(items, 'images asset').map(item => item.id), ['gallery'])
  assert.deepEqual(filterCommandPalette(items, 'open stats').map(item => item.id), ['stats'])
  assert.deepEqual(filterCommandPalette(items, 'open gallery'), [])
  assert.equal(filterCommandPalette(items, '   ').length, items.length)
})

test('wraps keyboard movement within the visible list', () => {
  assert.equal(moveCommandIndex(0, -1, 3), 2)
  assert.equal(moveCommandIndex(2, 1, 3), 0)
  assert.equal(moveCommandIndex(99, 0, 3), 2)
  assert.equal(moveCommandIndex(0, 1, 0), 0)
})

test('selects the first enabled command for initial focus', () => {
  assert.equal(firstEnabledCommand(items), 0)
  assert.equal(firstEnabledCommand([items[2], items[3]]), 1)
  assert.equal(firstEnabledCommand([items[2]]), 0)
})
