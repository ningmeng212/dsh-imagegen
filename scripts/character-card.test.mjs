import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHARACTER_CARD_LIMITS,
  CHARACTER_CARD_STORAGE_KEY,
  appendCharacterPrompt,
  characterCardSummary,
  loadCharacterCards,
  normalizeCharacterCard,
  saveCharacterCards,
} from '../src/client/character-card.ts'

function storage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => { values.set(key, value) },
    dump: () => Object.fromEntries(values),
  }
}

const dataUrl = 'data:image/jpeg;base64,AAAA'

test('loads an empty list when storage is missing or corrupt', () => {
  assert.deepEqual(loadCharacterCards(storage()), [])
  assert.deepEqual(loadCharacterCards(storage({ [CHARACTER_CARD_STORAGE_KEY]: '{broken' })), [])
})

test('normalizes cards, caps references and rejects invalid ones', () => {
  const card = normalizeCharacterCard({
    name: '  小满  ',
    description: 'd'.repeat(300),
    prompt: '  keep the same person  ',
    references: [
      { name: 'front.jpg', dataUrl, bytes: 12 },
      { name: 'duplicate.jpg', dataUrl, bytes: 12 },
      { name: 'bad', dataUrl: 'https://example.test/a.png', bytes: 5 },
      ...Array.from({ length: 4 }, (_, index) => ({ name: `ref-${index}.jpg`, dataUrl: `data:image/jpeg;base64,B${index}`, bytes: 3 })),
    ],
  }, 123)
  assert.equal(card?.name, '小满')
  assert.equal(card?.prompt, 'keep the same person')
  assert.equal(card?.description.length, CHARACTER_CARD_LIMITS.description)
  assert.equal(card?.references.length, CHARACTER_CARD_LIMITS.references)
  assert.equal(card?.references[0].name, 'front.jpg')
  assert.equal(card?.id.startsWith('character-'), true)
  assert.equal(card?.updatedAt, 123)
})

test('requires a name and never accepts image URLs as references', () => {
  assert.equal(normalizeCharacterCard({ prompt: 'x' }), undefined)
  const card = normalizeCharacterCard({ name: 'A', references: [{ dataUrl: 'https://example.test/a.jpg' }] })
  assert.deepEqual(card?.references, [])
})

test('saves and reloads normalized cards through localStorage', () => {
  const fake = storage()
  const ok = saveCharacterCards(fake, [
    { id: 'one', name: 'A', prompt: 'p' },
    { id: 'one', name: 'duplicate' },
  ], 42)
  assert.equal(ok, true)
  const loaded = loadCharacterCards(fake)
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].id, 'one')
  assert.equal(loaded[0].updatedAt, 42)
  assert.equal(JSON.parse(fake.getItem(CHARACTER_CARD_STORAGE_KEY)).length, 1)
})

test('reports storage failures without throwing', () => {
  const failing = { getItem: () => null, setItem: () => { throw new Error('full') } }
  assert.equal(saveCharacterCards(failing, [{ name: 'A' }]), false)
})

test('appends the character prompt once and keeps the existing prompt', () => {
  assert.equal(appendCharacterPrompt('', { prompt: 'keep the same person' }), 'keep the same person')
  assert.equal(appendCharacterPrompt('winter street', { prompt: 'keep the same person' }), 'winter street\n\nkeep the same person')
  assert.equal(appendCharacterPrompt('winter street\n\nkeep the same person', { prompt: 'keep the same person' }), 'winter street\n\nkeep the same person')
  assert.equal(appendCharacterPrompt('winter street', { prompt: '  ' }), 'winter street')
})

test('summary falls back to the prompt and collapses whitespace', () => {
  assert.equal(characterCardSummary({ id: 'a', name: 'A', description: 'desc', prompt: 'p', references: [], updatedAt: 1 }), 'desc')
  const long = 'word '.repeat(40)
  const summary = characterCardSummary({ id: 'a', name: 'A', description: '', prompt: long, references: [], updatedAt: 1 })
  assert.equal(summary.includes('\n'), false)
  assert.equal(summary.length <= 120, true)
})
