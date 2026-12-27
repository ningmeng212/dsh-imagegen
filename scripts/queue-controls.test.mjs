import assert from 'node:assert/strict'
import test from 'node:test'
import { GenerationTaskQueue } from '../src/task-queue.ts'

const ok = { images: [{ b64: 'x', mime: 'image/png' }] }
const requestOf = prompt => ({ mode: 'text', model: 'm', prompt, size: '', quality: '', detail: '', n: 1 })

async function waitFor(predicate, budgetMs = 5000) {
  const deadline = Date.now() + budgetMs
  for (;;) {
    if (predicate()) return
    if (Date.now() > deadline) throw new Error('condition not met in time')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

function gatedQueue(limit = 1) {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const queue = new GenerationTaskQueue(async request => {
    if (request.prompt === 'gated') await gate
    return ok
  }, limit)
  return { queue, release }
}

test('pause holds queued work until resume', async () => {
  const { queue, release } = gatedQueue(1)
  const first = queue.submit(requestOf('gated'))
  const second = queue.submit(requestOf('second'))
  await waitFor(() => queue.get(first.id)?.status === 'running')
  assert.equal(queue.get(second.id)?.status, 'queued')

  queue.pause()
  assert.equal(queue.isPaused(), true)
  release()
  await waitFor(() => queue.get(first.id)?.status === 'completed')
  await new Promise(resolve => setTimeout(resolve, 25))
  assert.equal(queue.get(second.id)?.status, 'queued', 'paused queue must not start work after capacity frees up')

  queue.resume()
  assert.equal(queue.isPaused(), false)
  await waitFor(() => queue.get(second.id)?.status === 'completed')
})

test('concurrency changes apply immediately and clamp to 1-8', async () => {
  const queue = new GenerationTaskQueue(async () => ok, 1)
  assert.equal(queue.concurrencyLimit(), 1)
  queue.setConcurrency(99)
  assert.equal(queue.concurrencyLimit(), 8)
  queue.setConcurrency(0)
  assert.equal(queue.concurrencyLimit(), 1)
  queue.setConcurrency(Number.NaN)
  assert.equal(queue.concurrencyLimit(), 4)

  const { queue: gated, release } = gatedQueue(1)
  const first = gated.submit(requestOf('gated'))
  const second = gated.submit(requestOf('second'))
  await waitFor(() => gated.get(first.id)?.status === 'running')
  assert.equal(gated.get(second.id)?.status, 'queued')
  gated.setConcurrency(2)
  await waitFor(() => gated.get(second.id)?.status === 'completed')
  release()
  await waitFor(() => gated.get(first.id)?.status === 'completed')
})

test('promote moves a queued task ahead of earlier submissions', async () => {
  const { queue, release } = gatedQueue(1)
  const first = queue.submit(requestOf('gated'))
  const earlier = queue.submit(requestOf('earlier'))
  const later = queue.submit(requestOf('later'))
  await waitFor(() => queue.get(first.id)?.status === 'running')
  assert.equal(queue.promote(later.id), true)
  assert.equal(queue.promote(first.id), false, 'running tasks cannot be promoted')
  assert.equal(queue.promote('missing'), false)
  const order = []
  queue.subscribe(task => { if (task.status === 'completed') order.push(task.request.prompt) })
  release()
  await waitFor(() => queue.get(earlier.id)?.status === 'completed' && queue.get(later.id)?.status === 'completed')
  assert.deepEqual(order, ['gated', 'later', 'earlier'])
})

test('clearTerminal removes finished tasks only', async () => {
  const { queue, release } = gatedQueue(1)
  const active = queue.submit(requestOf('gated'))
  const waiting = queue.submit(requestOf('waiting'))
  await waitFor(() => queue.get(active.id)?.status === 'running')
  assert.equal(queue.clearTerminal(), 0, 'nothing terminal yet')

  release()
  await waitFor(() => queue.get(waiting.id)?.status === 'completed')
  const removed = queue.clearTerminal()
  assert.equal(removed, 2)
  assert.equal(queue.summaries().length, 0)
  assert.equal(queue.get(active.id), undefined)
  assert.equal(queue.get(waiting.id), undefined)
})
