import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import {
  buildGenerationWebhookPayload,
  buildWebhookTestPayload,
  deliverWebhook,
  signWebhookBody,
} from '../src/webhook.ts'

test('signWebhookBody signs the exact body with the configured secret', () => {
  const body = '{"event":"generation.completed"}'
  const expected = `sha256=${createHmac('sha256', 'top-secret').update(body).digest('hex')}`
  assert.equal(signWebhookBody(body, 'top-secret'), expected)
})

test('generation payload includes bounded prompt and counts but never image bytes', () => {
  const payload = buildGenerationWebhookPayload('generation.completed', {
    model: 'gpt-image-2',
    prompt: 'a '.repeat(2000),
    mode: 'generate',
    size: '1024x1024',
    quality: 'high',
  }, {
    taskId: 'task-1',
    result: { images: [{ b64: 'secret-bytes', mime: 'image/png', durationMs: 42 }, { b64: 'x', mime: 'image/png' }] },
    now: 1000,
    id: 'delivery-1',
  })
  assert.equal(payload.event, 'generation.completed')
  assert.equal(payload.id, 'delivery-1')
  assert.equal(payload.taskId, 'task-1')
  assert.equal(payload.prompt?.length, 1000)
  assert.equal(payload.count, 2)
  assert.equal(payload.durationMs, 42)
  assert.equal(JSON.stringify(payload).includes('secret-bytes'), false)
})

test('failed payload carries a bounded error and failed status', () => {
  const payload = buildGenerationWebhookPayload('generation.failed', {
    model: 'gpt-image-2', prompt: 'x', mode: 'edit', size: 'auto', quality: 'auto',
  }, { error: 'e'.repeat(900), now: 2000, id: 'delivery-2' })
  assert.equal(payload.status, 'failed')
  assert.equal(payload.error?.length, 500)
})

test('deliverWebhook posts JSON, event headers, and an optional signature', async () => {
  let captured
  const result = await deliverWebhook({
    url: 'https://example.com/hook',
    secret: 'secret',
    payload: buildWebhookTestPayload(3000),
    fetchImpl: async (url, init) => {
      captured = { url, init }
      return new Response(null, { status: 204 })
    },
  })
  assert.deepEqual(result, { ok: true, status: 204 })
  assert.equal(captured.url, 'https://example.com/hook')
  assert.equal(captured.init.method, 'POST')
  assert.equal(captured.init.headers['content-type'], 'application/json')
  assert.equal(captured.init.headers['x-imagegen-event'], 'webhook.test')
  assert.equal(captured.init.headers['x-imagegen-signature'], signWebhookBody(captured.init.body, 'secret'))
})

test('deliverWebhook rejects invalid protocols and reports non-2xx responses', async () => {
  assert.equal((await deliverWebhook({ url: 'file:///tmp/x', payload: buildWebhookTestPayload() })).ok, false)
  assert.equal((await deliverWebhook({ url: 'not a url', payload: buildWebhookTestPayload() })).ok, false)
  const result = await deliverWebhook({
    url: 'http://127.0.0.1:1/hook',
    payload: buildWebhookTestPayload(),
    fetchImpl: async () => new Response('no', { status: 500 }),
  })
  assert.equal(result.ok, false)
  assert.equal(result.status, 500)
})
