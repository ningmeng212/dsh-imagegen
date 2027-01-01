import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import {
  clearPromptHistory, listPromptHistory, PROMPT_HISTORY_LIMIT, recordPromptHistory, removePromptHistory,
  setPromptFavorite,
} from '../src/prompt-history-store.ts'
import { PROMPT_HISTORY_API } from '../src/protocol.ts'
import { makeRoutes } from '../lib/index.js'

async function tempRoot(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-prompts-'))
  t.after(async () => { await fs.rm(root, { recursive: true, force: true }) })
  return root
}

test('prompt versions deduplicate by exact text and track usage', async t => {
  const root = await tempRoot(t)
  const first = await recordPromptHistory({ text: '  a cat  ', model: 'm1', mode: 'text' }, root, 100)
  assert.equal(first.length, 1)
  assert.equal(first[0].text, 'a cat')
  assert.equal(first[0].uses, 1)

  const second = await recordPromptHistory({ text: 'a cat', model: 'm2', mode: 'edit' }, root, 200)
  assert.equal(second.length, 1)
  assert.equal(second[0].id, first[0].id)
  assert.equal(second[0].uses, 2)
  assert.equal(second[0].createdAt, 100)
  assert.equal(second[0].lastUsedAt, 200)
  assert.equal(second[0].model, 'm2')
  assert.equal(second[0].mode, 'edit')

  const third = await recordPromptHistory({ text: 'a dog' }, root, 300)
  assert.deepEqual(third.map(item => item.text), ['a dog', 'a cat'])
  assert.deepEqual((await listPromptHistory(root)).map(item => item.text), ['a dog', 'a cat'])
})

test('prompt versions are capped to the configured limit', async t => {
  const root = await tempRoot(t)
  for (let index = 0; index <= PROMPT_HISTORY_LIMIT; index++) {
    await recordPromptHistory({ text: `prompt-${index}` }, root, index)
  }
  const versions = await listPromptHistory(root)
  assert.equal(versions.length, PROMPT_HISTORY_LIMIT)
  assert.equal(versions[0].text, `prompt-${PROMPT_HISTORY_LIMIT}`)
  assert.equal(versions.some(item => item.text === 'prompt-0'), false)
})

test('prompt versions remove, clear and survive corrupt storage', async t => {
  const root = await tempRoot(t)
  const [entry] = await recordPromptHistory({ text: 'keep me' }, root, 1)
  assert.deepEqual((await removePromptHistory(entry.id, root)).length, 0)
  await recordPromptHistory({ text: 'another' }, root, 2)
  await clearPromptHistory(root)
  assert.deepEqual(await listPromptHistory(root), [])

  await fs.writeFile(path.join(root, 'prompts.json'), '{bad json', 'utf8')
  assert.deepEqual(await listPromptHistory(root), [])
  const recovered = await recordPromptHistory({ text: 'after corrupt' }, root, 3)
  assert.deepEqual(recovered.map(item => item.text), ['after corrupt'])
})

test('prompt favorites are pinned and survive trimming', async t => {
  const root = await tempRoot(t)
  const [old] = await recordPromptHistory({ text: 'old favorite' }, root, 1)
  const pinned = await setPromptFavorite(old.id, true, root)
  assert.equal(pinned[0].id, old.id)
  assert.equal(pinned[0].favorite, true)

  const newer = await recordPromptHistory({ text: 'newer' }, root, 2)
  assert.equal(newer[0].text, 'old favorite')
  assert.equal(newer[0].favorite, true)
  assert.equal(newer[1].text, 'newer')

  for (let index = 0; index < PROMPT_HISTORY_LIMIT; index++) {
    await recordPromptHistory({ text: `filler-${index}` }, root, 10 + index)
  }
  const versions = await listPromptHistory(root)
  assert.equal(versions.length, PROMPT_HISTORY_LIMIT)
  assert.equal(versions.some(item => item.id === old.id && item.favorite === true), true)
  const raw = JSON.parse(await fs.readFile(path.join(root, 'prompts.json'), 'utf8'))
  assert.equal(raw.some(item => item.id === old.id && item.favorite === true), true)

  const unpinned = await setPromptFavorite(old.id, false, root)
  assert.equal(unpinned.some(item => item.id === old.id && item.favorite === true), false)
  assert.equal(unpinned[0].text, `filler-${PROMPT_HISTORY_LIMIT - 1}`)
})

function invoke(route, body) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    headers: { host: 'localhost:3000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    method: 'POST',
    url: route.path,
  })
  return new Promise(resolve => {
    let content
    return route.handler(request, { writeHead() {}, end(value) { content = value; resolve(JSON.parse(content)) } })
  })
}

test('prompt version HTTP routes validate requests and return the updated list', async () => {
  const routes = makeRoutes({
    settings: { describe: () => [], mutate: async () => {} },
    resolve: () => ({ apiUrl: '', apiKey: '' }),
    promptHistory: {
      list: async () => [],
      record: async input => [{ id: 'p1', text: input.text, createdAt: 1, lastUsedAt: 1, uses: 1 }],
      remove: async () => [{ id: 'p2', text: 'remaining', createdAt: 1, lastUsedAt: 1, uses: 1 }],
      favorite: async (id, favorite) => [{ id, text: 'pinned', createdAt: 1, lastUsedAt: 1, uses: 1, favorite }],
      clear: async () => {},
    },
  })
  const route = endpoint => routes.find(item => item.path === endpoint && item.kind === 'exact')
  assert.deepEqual((await invoke(route(PROMPT_HISTORY_API.list), {})).versions, [])
  const added = await invoke(route(PROMPT_HISTORY_API.add), { text: '  cat  ', model: 'm1' })
  assert.equal(added.ok, true)
  assert.equal(added.versions[0].text, 'cat')
  const invalid = await invoke(route(PROMPT_HISTORY_API.add), { text: '   ' })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.code, 'prompt-version-invalid')
  const removed = await invoke(route(PROMPT_HISTORY_API.remove), { id: 'p1' })
  assert.equal(removed.ok, true)
  assert.equal(removed.versions[0].text, 'remaining')
  const badRemove = await invoke(route(PROMPT_HISTORY_API.remove), {})
  assert.equal(badRemove.code, 'prompt-version-invalid')
  const favorite = await invoke(route(PROMPT_HISTORY_API.favorite), { id: 'p1', favorite: true })
  assert.equal(favorite.ok, true)
  assert.equal(favorite.versions[0].favorite, true)
  const badFavorite = await invoke(route(PROMPT_HISTORY_API.favorite), { id: 'p1' })
  assert.equal(badFavorite.code, 'prompt-version-invalid')
  assert.equal((await invoke(route(PROMPT_HISTORY_API.clear), {})).ok, true)
})
