import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  GATEWAY_KEY_LIMIT,
  createGatewayKey,
  gatewayImageResponse,
  gatewayModelsResponse,
  gatewayTokenFromAuthorization,
  listGatewayKeys,
  parseGatewayImageRequest,
  revokeGatewayKey,
  verifyGatewayKey,
} from '../src/api-gateway.ts'

async function tempRoot() {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'imagegen-gateway-'))
}

test('gateway keys are hashed on disk and only shown once', async () => {
  const root = await tempRoot()
  const created = await createGatewayKey({ name: '  脚本  ' }, root, 1_700_000_000_000)
  assert.ok(created.key.startsWith('dshimg_'))
  assert.equal(created.record.name, '脚本')
  assert.equal(created.record.prefix, created.key.slice(0, 'dshimg_'.length + 8))

  const raw = await fs.readFile(path.join(root, 'api-keys.json'), 'utf8')
  assert.ok(!raw.includes(created.key))
  assert.match(raw, /"hash": "[0-9a-f]{64}"/)

  const listed = await listGatewayKeys(root, true)
  assert.equal(listed.trustedHost, true)
  assert.equal(listed.keys.length, 1)
  assert.equal('hash' in listed.keys[0], false)
  assert.equal('key' in listed.keys[0], false)
  assert.equal((await verifyGatewayKey(created.key, root))?.id, created.record.id)
  assert.equal(await verifyGatewayKey('dshimg_wrong', root), undefined)
})

test('revoked gateway keys stop working and repeated revoke is harmless', async () => {
  const root = await tempRoot()
  const created = await createGatewayKey({}, root, 1_700_000_000_000)
  assert.equal(created.record.name, 'API Key 1')
  await revokeGatewayKey(created.record.id, root, 1_700_000_001_000)
  await revokeGatewayKey(created.record.id, root, 1_700_000_002_000)
  assert.equal(await verifyGatewayKey(created.key, root), undefined)
  const listed = await listGatewayKeys(root)
  assert.equal(listed.keys[0]?.revokedAt, 1_700_000_001_000)
  await assert.rejects(() => revokeGatewayKey('missing', root), /API 密钥不存在/)
})

test('gateway enforces the active key cap', async () => {
  const root = await tempRoot()
  for (let index = 0; index < GATEWAY_KEY_LIMIT; index += 1) {
    await createGatewayKey({ name: `key-${index}` }, root, 1_700_000_000_000 + index)
  }
  await assert.rejects(() => createGatewayKey({}, root, 1_700_000_100_000), /最多只能保留/)
})

test('Bearer header parsing is case-insensitive and bounded', () => {
  assert.equal(gatewayTokenFromAuthorization('Bearer abc'), 'abc')
  assert.equal(gatewayTokenFromAuthorization('bearer  def  '), 'def')
  assert.equal(gatewayTokenFromAuthorization('Basic abc'), undefined)
  assert.equal(gatewayTokenFromAuthorization(undefined), undefined)
  assert.equal(gatewayTokenFromAuthorization(`Bearer ${'x'.repeat(300)}`), undefined)
})

test('OpenAI image requests map to plugin size and quality fields', () => {
  const parsed = parseGatewayImageRequest({
    model: 'gpt-image-2.6-sunburst',
    prompt: 'a cat',
    size: '1536x1024',
    quality: 'high',
    n: 2,
    detail: 'high',
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.request.mode, 'text')
  assert.equal(parsed.request.size, '3:2')
  assert.equal(parsed.request.quality, '4k')
  assert.equal(parsed.request.qualityTier, 'high')
  assert.equal(parsed.request.n, 2)
  assert.equal(parsed.request.detail, 'high')

  const auto = parseGatewayImageRequest({ prompt: 'x' })
  assert.equal(auto.ok, true)
  if (auto.ok) {
    assert.equal(auto.request.size, 'auto')
    assert.equal(auto.request.quality, 'auto')
    assert.equal(auto.request.n, 1)
  }
})

test('explicit quality_tier overrides the clarity mapping and invalid fields are rejected', () => {
  const parsed = parseGatewayImageRequest({ prompt: 'x', quality: 'low', quality_tier: 'max' })
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    assert.equal(parsed.request.quality, '1k')
    assert.equal(parsed.request.qualityTier, 'max')
  }
  assert.equal(parseGatewayImageRequest({ prompt: '' }).ok, false)
  assert.equal(parseGatewayImageRequest({ prompt: 'x', size: '999x999' }).ok, false)
  assert.equal(parseGatewayImageRequest({ prompt: 'x', quality: 'ultra' }).ok, false)
  assert.equal(parseGatewayImageRequest({ prompt: 'x', quality_tier: 'ultra' }).ok, false)
  assert.equal(parseGatewayImageRequest({ prompt: 'x', n: 5 }).ok, false)
  assert.equal(parseGatewayImageRequest({ prompt: 'x', n: 1.5 }).ok, false)
  assert.equal(parseGatewayImageRequest({ prompt: 'x', response_format: 'url' }).ok, false)
})

test('OpenAI response shapes are stable', () => {
  const images = gatewayImageResponse({ images: [{ b64: 'AAAA', mime: 'image/png', revisedPrompt: 'better' }] }, 42)
  assert.deepEqual(images, { created: 42, data: [{ b64_json: 'AAAA', revised_prompt: 'better' }] })
  const models = gatewayModelsResponse([{ id: 'a', owned_by: 'Ch' }])
  assert.equal(models.object, 'list')
  assert.deepEqual(models.data, [{ id: 'a', object: 'model', created: 0, owned_by: 'Ch' }])
})
