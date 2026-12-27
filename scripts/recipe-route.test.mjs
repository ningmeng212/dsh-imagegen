/**
 * HTTP contract for recipe and local-storage-usage routes against the built
 * plugin bundle. DSH_HOME points the bundled stores at a temporary directory.
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-recipe-routes-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')

after(async () => { await fs.rm(root, { recursive: true, force: true }) })

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function invoke(route, body) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    headers: { host: 'localhost:3000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    method: 'POST',
    url: route.path,
  })
  let status
  let content
  await route.handler(request, { writeHead(value) { status = value }, end(value) { content = value } })
  return { status, body: JSON.parse(content) }
}

const routes = makeRoutes({
  settings: { describe: () => [], mutate: async () => {} },
  resolve: () => ({ apiUrl: '', apiKey: '' }),
})
const route = suffix => routes.find(route => route.path === `/api/dsh-imagegen/${suffix}` && route.kind === 'exact')

test('recipe routes save, list and remove through the host bundle', async () => {
  const save = route('recipes/save')
  const list = route('recipes/list')
  const remove = route('recipes/remove')
  assert.ok(save && list && remove)

  const saved = await invoke(save, { recipe: {
    name: 'Cat', prompt: 'a cat', mode: 'edit', model: 'gpt-image-2', channelId: 'default',
    size: '1024x1024', quality: 'high', n: 2, detail: 'high',
    references: [{ name: 'ref.png', mime: 'image/png', dataUrl: `data:image/png;base64,${PNG}` }],
  } })
  assert.equal(saved.body.ok, true)
  assert.equal(saved.body.recipe.name, 'Cat')
  assert.equal(saved.body.recipe.size, '1:1')
  assert.equal(saved.body.recipe.quality, '4k')
  assert.equal(saved.body.recipe.references.length, 1)

  const listed = await invoke(list, {})
  assert.equal(listed.body.ok, true)
  assert.deepEqual(listed.body.recipes.map(item => item.id), [saved.body.recipe.id])

  const invalid = await invoke(save, { recipe: { prompt: '   ' } })
  assert.equal(invalid.body.ok, false)
  assert.equal(invalid.body.code, 'recipe-prompt-required')

  const removed = await invoke(remove, { id: saved.body.recipe.id })
  assert.equal(removed.body.ok, true)
  assert.deepEqual(removed.body.recipes, [])
})

test('storage usage route reports local files', async () => {
  const usage = route('storage/usage')
  assert.ok(usage)
  const before = await invoke(usage, {})
  const initialTotal = before.body.usage.totalBytes
  await fs.writeFile(path.join(root, 'dsh-imagegen', 'recipes.json'), '[]', 'utf8').catch(async () => {
    await fs.mkdir(path.join(root, 'dsh-imagegen'), { recursive: true })
    await fs.writeFile(path.join(root, 'dsh-imagegen', 'recipes.json'), '[]', 'utf8')
  })
  const after = await invoke(usage, {})
  assert.equal(after.body.ok, true)
  assert.ok(after.body.usage.categories.some(category => category.id === 'recipes' && category.bytes > 0))
  assert.ok(after.body.usage.totalBytes >= initialTotal)
})

test('storage audit and cleanup routes expose safe cleanup through the host bundle', async () => {
  const audit = route('storage/audit')
  const clean = route('storage/clean')
  assert.ok(audit && clean)
  const audited = await invoke(audit, { days: 30 })
  assert.equal(audited.body.ok, true)
  assert.equal(audited.body.audit.expiredDays, 30)
  assert.ok(audited.body.audit.trash.history)
  assert.ok(audited.body.audit.trash.gallery)
  assert.ok(audited.body.audit.thumbnails)
  assert.ok(audited.body.audit.orphans)
  const invalid = await invoke(clean, { action: 'bogus' })
  assert.equal(invalid.body.ok, false)
  assert.equal(invalid.body.code, 'storage-clean-invalid')
  const thumbs = await invoke(clean, { action: 'thumbs' })
  assert.equal(thumbs.body.ok, true)
  assert.equal(thumbs.body.result.action, 'thumbs')
  const invalidDays = await invoke(audit, { days: 0 })
  assert.equal(invalidDays.body.ok, false)
  assert.equal(invalidDays.body.code, 'storage-audit-failed')
})
