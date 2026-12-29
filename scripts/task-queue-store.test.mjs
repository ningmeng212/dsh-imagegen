import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  decodeTaskQueue,
  serializeTaskQueue,
  TaskQueueStore,
  taskQueueFilePath,
} from '../src/task-queue-store.ts'
import { GenerationTaskQueue } from '../src/task-queue.ts'

const request = (overrides = {}) => ({
  mode: 'generate',
  model: 'gpt-image-2',
  prompt: 'a red apple',
  size: '1:1',
  quality: 'auto',
  n: 1,
  detail: '',
  ...overrides,
})

const task = (id, status, createdAt, extra = {}) => ({
  id,
  request: request(),
  status,
  createdAt,
  ...extra,
})

test('serializes only active tasks and omits results', () => {
  const saved = serializeTaskQueue([
    task('done', 'completed', 1, { result: { images: [{ b64: 'x', mime: 'image/png' }] } }),
    task('run', 'running', 3, { startedAt: 4 }),
    task('wait', 'queued', 2),
  ], true, { now: new Date('2026-01-02T00:00:00.000Z') })
  const state = JSON.parse(saved)
  assert.equal(state.version, 1)
  assert.equal(state.paused, true)
  assert.equal(state.savedAt, '2026-01-02T00:00:00.000Z')
  assert.deepEqual(state.tasks.map(item => item.id), ['wait', 'run'])
  assert.ok(state.tasks.every(item => item.status === 'queued'))
  assert.ok(state.tasks.every(item => item.result === undefined))

  const decoded = decodeTaskQueue(saved)
  assert.equal(decoded.corrupted, false)
  assert.equal(decoded.paused, true)
  assert.deepEqual(decoded.tasks.map(item => item.id), ['wait', 'run'])
})

test('rejects corrupt files and invalid or duplicate tasks', () => {
  assert.deepEqual(decodeTaskQueue('not json'), { paused: false, tasks: [], skipped: 0, corrupted: true })
  assert.equal(decodeTaskQueue('{"version":99,"tasks":[]}').corrupted, true)

  const decoded = decodeTaskQueue(JSON.stringify({
    version: 1,
    paused: false,
    tasks: [
      { id: 'ok', request: request(), status: 'queued', createdAt: 10 },
      { id: 'ok', request: request(), status: 'queued', createdAt: 11 },
      { id: 'bad', request: { mode: 'generate' }, status: 'queued', createdAt: 12 },
      { id: '', request: request(), status: 'queued', createdAt: 13 },
    ],
  }))
  assert.deepEqual(decoded.tasks.map(item => item.id), ['ok'])
  assert.equal(decoded.skipped, 3)
  assert.equal(decoded.corrupted, false)
})

test('respects task-count and byte limits while keeping oldest tasks', () => {
  const tasks = [
    task('oldest', 'queued', 1),
    task('middle', 'queued', 2),
    task('newest', 'queued', 3),
  ]
  const limited = JSON.parse(serializeTaskQueue(tasks, false, { maxTasks: 2 }))
  assert.deepEqual(limited.tasks.map(item => item.id), ['oldest', 'middle'])

  const tiny = JSON.parse(serializeTaskQueue(tasks, false, { maxBytes: 1 }))
  assert.deepEqual(tiny.tasks, [])
})

test('round-trips queue state through an atomic file store', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'dsh-imagegen-queue-'))
  try {
    const file = taskQueueFilePath(directory)
    const store = new TaskQueueStore(file)
    assert.deepEqual(store.load(), { paused: false, tasks: [], skipped: 0, corrupted: false })

    store.save([task('one', 'running', 5), task('two', 'completed', 6)], true, new Date('2026-01-02T00:00:00.000Z'))
    const loaded = store.load()
    assert.equal(loaded.paused, true)
    assert.deepEqual(loaded.tasks.map(item => item.id), ['one'])

    writeFileSync(file, '{broken', 'utf8')
    assert.equal(store.load().corrupted, true)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('restores tasks in FIFO order and does not auto-start while paused', async () => {
  const order = []
  const queue = new GenerationTaskQueue(async (_request, _signal, taskId) => {
    order.push(taskId)
    return { images: [] }
  }, 1)
  const count = queue.restore({
    paused: true,
    tasks: [
      { id: 'new', request: request(), createdAt: 200 },
      { id: 'old', request: request(), createdAt: 100 },
    ],
  })
  assert.equal(count, 2)
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(order, [])
  assert.equal(queue.isPaused(), true)

  queue.resume()
  for (let attempt = 0; attempt < 50 && order.length < 2; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  assert.deepEqual(order, ['old', 'new'])
})

test('persistence callback receives active tasks and pause changes', () => {
  const calls = []
  const queue = new GenerationTaskQueue(async () => ({ images: [] }), 1, undefined, (tasks, paused) => {
    calls.push({ active: tasks.filter(item => item.status === 'queued' || item.status === 'running').map(item => item.id), paused })
  })
  queue.pause()
  const submitted = queue.submit(request())
  assert.deepEqual(calls.at(-1), { active: [submitted.id], paused: true })
  queue.cancel(submitted.id)
  assert.deepEqual(calls.at(-1), { active: [], paused: true })
  queue.resume()
  assert.deepEqual(calls.at(-1), { active: [], paused: false })
})
