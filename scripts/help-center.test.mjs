import test from 'node:test'
import assert from 'node:assert/strict'
import { HELP_TOPICS, searchHelpTopics } from '../src/client/help-center.ts'

const resolve = key => key

test('help topics have unique ids and searchable keywords', () => {
  const ids = HELP_TOPICS.map(topic => topic.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(HELP_TOPICS.length >= 8)
  for (const topic of HELP_TOPICS) {
    assert.ok(topic.keywords.length > 0)
  }
})

test('empty query returns every topic', () => {
  assert.equal(searchHelpTopics('', resolve).length, HELP_TOPICS.length)
  assert.equal(searchHelpTopics('   ', resolve).length, HELP_TOPICS.length)
})

test('search matches localized titles and keywords case-insensitively', () => {
  const quality = searchHelpTopics('QUALITY', resolve)
  assert.equal(quality.length, 1)
  assert.equal(quality[0].id, 'quality')
  const redact = searchHelpTopics('打码', resolve)
  assert.ok(redact.length >= 1)
  assert.ok(redact.some(topic => topic.id === 'local-tools'))
})

test('multiple terms are ANDed and unknown terms return nothing', () => {
  assert.equal(searchHelpTopics('brand kit', resolve)[0]?.id, 'prompts')
  assert.deepEqual(searchHelpTopics('brand nonexistent', resolve), [])
})

test('search resolves body text as well', () => {
  const resolveBody = key => key.endsWith('.body') ? 'special-sentinel-text' : 'title'
  assert.equal(searchHelpTopics('special-sentinel', resolveBody).length, HELP_TOPICS.length)
})
