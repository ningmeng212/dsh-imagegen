import test from 'node:test'
import assert from 'node:assert/strict'
import { invitePortalUrl, normalizePublicBaseUrl } from '../src/client/public-base-url.ts'
import { REMOTE_INVITE_API } from '../src/protocol.ts'

test('normalizePublicBaseUrl strips trailing slashes and keeps a path prefix', () => {
  assert.equal(normalizePublicBaseUrl('  https://dshimg212.loca.lt/  '), 'https://dshimg212.loca.lt')
  assert.equal(normalizePublicBaseUrl('http://192.168.1.8:3081/base/'), 'http://192.168.1.8:3081/base')
  assert.equal(normalizePublicBaseUrl(''), '')
  assert.equal(normalizePublicBaseUrl(undefined), '')
})

test('normalizePublicBaseUrl rejects unsupported, credentialed and query URLs', () => {
  assert.equal(normalizePublicBaseUrl('ftp://example.com'), '')
  assert.equal(normalizePublicBaseUrl('https://user:pass@example.com'), '')
  assert.equal(normalizePublicBaseUrl('https://example.com/?a=1'), '')
  assert.equal(normalizePublicBaseUrl('https://example.com/#x'), '')
  assert.equal(normalizePublicBaseUrl('not a url'), '')
})

test('invitePortalUrl prefers the configured public base and otherwise falls back', () => {
  assert.equal(
    invitePortalUrl('https://dshimg212.loca.lt/', 'http://127.0.0.1:3080'),
    `https://dshimg212.loca.lt${REMOTE_INVITE_API.portal}`,
  )
  assert.equal(
    invitePortalUrl('', 'http://127.0.0.1:3080'),
    `http://127.0.0.1:3080${REMOTE_INVITE_API.portal}`,
  )
  assert.equal(invitePortalUrl('bad url', 'https://example.com/'), `https://example.com${REMOTE_INVITE_API.portal}`)
  assert.equal(invitePortalUrl('', ''), REMOTE_INVITE_API.portal)
})
