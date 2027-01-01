import assert from 'node:assert/strict'
import test from 'node:test'
import { invitePortalHtml } from '../src/invite-portal.ts'

test('invite portal script parses and exposes quota and model controls', () => {
  const html = invitePortalHtml()
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1] ?? '')
  assert.equal(scripts.length, 1)
  assert.doesNotThrow(() => new Function(scripts[0]))
  assert.ok(html.includes('id="manage-quota"'))
  assert.ok(html.includes('id="manage-total-quota"'))
  assert.ok(html.includes('id="manage-sizes"'))
  assert.ok(html.includes('id="manage-models"'))
  assert.ok(html.includes('每日生成上限'))
  assert.ok(html.includes('总生成上限'))
  assert.ok(html.includes('允许的画幅'))
  assert.ok(html.includes('允许的模型'))
  assert.ok(html.includes('每日不限'))
  assert.ok(html.includes('今日已用'))
  assert.ok(html.includes('limits.dataset.models'))
  assert.ok(html.includes('limits.dataset.sizes'))
})

test('invite portal exposes optional reference image editing controls', () => {
  const html = invitePortalHtml()
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1] ?? '')
  assert.doesNotThrow(() => new Function(scripts[0]))
  assert.ok(html.includes('id="reference"'))
  assert.ok(html.includes('id="reference-preview"'))
  assert.ok(html.includes('id="reference-clear"'))
  assert.ok(html.includes('id="reference-hint"'))
  assert.ok(scripts[0].includes('requestBody.mode = \'edit\''))
  assert.ok(scripts[0].includes('requestBody.image = state.reference.dataUrl'))
  assert.ok(scripts[0].includes("session.editModels"))
})
