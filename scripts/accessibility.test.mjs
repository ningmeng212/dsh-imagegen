import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ACCESSIBILITY_ATTR,
  ACCESSIBILITY_STORAGE_KEY,
  DEFAULT_ACCESSIBILITY_PREFERENCES,
  accessibilityTokens,
  applyAccessibilityPreferences,
  initializeAccessibilityPreferences,
  loadAccessibilityPreferences,
  parseAccessibilityPreferences,
  saveAccessibilityPreferences,
  serializeAccessibilityPreferences,
} from '../src/client/accessibility.ts'

function fakeStorage(initial) {
  const map = new Map(initial ?? [])
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
  }
}

function fakeRoot() {
  const attributes = new Map()
  return {
    attributes,
    setAttribute: (name, value) => { attributes.set(name, value) },
    removeAttribute: (name) => { attributes.delete(name) },
  }
}

test('parseAccessibilityPreferences falls back to defaults for invalid input', () => {
  assert.deepEqual(parseAccessibilityPreferences(null), DEFAULT_ACCESSIBILITY_PREFERENCES)
  assert.deepEqual(parseAccessibilityPreferences('not json'), DEFAULT_ACCESSIBILITY_PREFERENCES)
  assert.deepEqual(parseAccessibilityPreferences('[]'), DEFAULT_ACCESSIBILITY_PREFERENCES)
  assert.deepEqual(parseAccessibilityPreferences('{"reducedMotion":"yes","largeText":1,"highContrast":true}'), {
    reducedMotion: false,
    largeText: false,
    highContrast: true,
  })
})

test('serialize and parse round-trip every flag', () => {
  const prefs = { reducedMotion: true, largeText: false, highContrast: true }
  assert.deepEqual(parseAccessibilityPreferences(serializeAccessibilityPreferences(prefs)), prefs)
})

test('accessibilityTokens emits enabled tokens in stable order', () => {
  assert.deepEqual(accessibilityTokens(DEFAULT_ACCESSIBILITY_PREFERENCES), [])
  assert.deepEqual(accessibilityTokens({ reducedMotion: false, largeText: true, highContrast: false }), ['large-text'])
  assert.deepEqual(accessibilityTokens({ reducedMotion: true, largeText: true, highContrast: true }), [
    'reduced-motion',
    'large-text',
    'high-contrast',
  ])
})

test('applyAccessibilityPreferences writes and clears the root attribute', () => {
  const root = fakeRoot()
  applyAccessibilityPreferences({ reducedMotion: true, largeText: false, highContrast: true }, root)
  assert.equal(root.attributes.get(ACCESSIBILITY_ATTR), 'reduced-motion high-contrast')
  applyAccessibilityPreferences(DEFAULT_ACCESSIBILITY_PREFERENCES, root)
  assert.equal(root.attributes.has(ACCESSIBILITY_ATTR), false)
})

test('load and save use localStorage-style storage and tolerate failures', () => {
  const storage = fakeStorage()
  assert.deepEqual(loadAccessibilityPreferences(storage), DEFAULT_ACCESSIBILITY_PREFERENCES)
  saveAccessibilityPreferences({ reducedMotion: true, largeText: true, highContrast: false }, storage)
  assert.equal(storage.map.has(ACCESSIBILITY_STORAGE_KEY), true)
  assert.deepEqual(loadAccessibilityPreferences(storage), {
    reducedMotion: true,
    largeText: true,
    highContrast: false,
  })

  const broken = {
    getItem: () => { throw new Error('blocked') },
    setItem: () => { throw new Error('blocked') },
  }
  assert.deepEqual(loadAccessibilityPreferences(broken), DEFAULT_ACCESSIBILITY_PREFERENCES)
  assert.doesNotThrow(() => { saveAccessibilityPreferences(DEFAULT_ACCESSIBILITY_PREFERENCES, broken) })
  assert.deepEqual(loadAccessibilityPreferences(undefined), DEFAULT_ACCESSIBILITY_PREFERENCES)
})

test('initializeAccessibilityPreferences loads saved prefs and applies them', () => {
  const storage = fakeStorage([[ACCESSIBILITY_STORAGE_KEY, JSON.stringify({ reducedMotion: false, largeText: true, highContrast: false })]])
  const root = fakeRoot()
  const applied = initializeAccessibilityPreferences(storage, root)
  assert.deepEqual(applied, { reducedMotion: false, largeText: true, highContrast: false })
  assert.equal(root.attributes.get(ACCESSIBILITY_ATTR), 'large-text')
})
