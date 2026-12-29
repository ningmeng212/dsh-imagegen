/** In-memory, host-resident image generation queue. */

import { randomUUID } from 'node:crypto'
import type { GenerateRequest, GenerateResult, GenerationTask, GenerationTaskSummary } from './protocol.ts'

export type GenerationTaskListener = (task: GenerationTask) => void
export type GenerationTaskPersistence = (tasks: readonly GenerationTask[], paused: boolean) => void

/** Terminal tasks kept in memory with their full results. Older terminal
 *  tasks are dropped from the queue entirely: their images live in the
 *  history store on disk, the poll feed only ever surfaced the newest rows,
 *  and an unbounded array kept every base64 result resident until restart. */
export const RETAINED_TERMINAL_TASKS = 50

/** Cap on the decoded image bytes held by terminal task results. High-res 8K
 *  batches can exceed a hundred MiB each, so count-based retention alone does
 *  not bound host memory; older terminal results are evicted once the live
 *  set crosses this budget (finished images stay available in history). */
export const MAX_TERMINAL_RESULT_BYTES = 64 * 1024 * 1024

/** Upper bound for the host-wide concurrency setting. */
export const MAX_QUEUE_CONCURRENCY = 8

function normalizeConcurrency(value: number): number {
  if (!Number.isFinite(value)) return 4
  return Math.min(MAX_QUEUE_CONCURRENCY, Math.max(1, Math.floor(value)))
}

function resultBytes(task: GenerationTask): number {
  if (task.result === undefined) return 0
  return task.result.images.reduce((total, image) => total + Buffer.byteLength(image.b64, 'base64'), 0)
}

/** Read the live status at call time: cancel() mutates the task object after
 *  runTask started, which TypeScript's local narrowing cannot see. */
function isCancelled(task: GenerationTask): boolean {
  return task.status === 'cancelled'
}

export class GenerationTaskQueue {
  private readonly tasks: GenerationTask[] = []
  private readonly controllers = new Map<string, AbortController>()
  private readonly listeners = new Set<GenerationTaskListener>()
  private running = 0
  private paused = false
  private limit: number
  // Plain fields assigned in the constructor body: parameter properties are
  // not expressible under Node's strip-only TS mode, which the unit tests use.
  private readonly run: (request: GenerateRequest, signal: AbortSignal, taskId?: string) => Promise<GenerateResult>
  private readonly maxTerminalResultBytes: number
  private readonly persistence?: GenerationTaskPersistence

  constructor(
    run: (request: GenerateRequest, signal: AbortSignal, taskId?: string) => Promise<GenerateResult>,
    concurrency = 1,
    maxTerminalResultBytes = MAX_TERMINAL_RESULT_BYTES,
    persistence?: GenerationTaskPersistence,
  ) {
    this.run = run
    this.limit = normalizeConcurrency(concurrency)
    this.maxTerminalResultBytes = Math.max(0, maxTerminalResultBytes)
    this.persistence = persistence
  }

  /** Whether queued work is paused. Running tasks keep their upstream call. */
  isPaused(): boolean {
    return this.paused
  }

  /** Current host-wide concurrency limit. */
  concurrencyLimit(): number {
    return this.limit
  }

  /** Apply a live concurrency setting (1–8, default 4). */
  setConcurrency(value: number): void {
    const next = normalizeConcurrency(value)
    if (next === this.limit) return
    this.limit = next
    this.drain()
  }

  /** Stop starting queued tasks; already-running requests continue. */
  pause(): void {
    this.paused = true
    this.persist()
  }

  /** Resume queued tasks and fill available capacity immediately. */
  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.persist()
    this.drain()
  }

  /** Remove finished tasks from memory, keeping active work untouched. */
  clearTerminal(): number {
    let removed = 0
    for (let index = this.tasks.length - 1; index >= 0; index--) {
      const status = this.tasks[index]!.status
      if (status === 'queued' || status === 'running') continue
      this.tasks.splice(index, 1)
      removed += 1
    }
    return removed
  }

  /**
   * Move a queued task to the head of the waiting line. The internal array is
   * newest-first and `drain()` starts the oldest with `findLast`, so appending
   * the promoted task makes it the very next one. Returns false when the id is
   * missing or the task is not queued.
   */
  promote(id: string): boolean {
    const index = this.tasks.findIndex(task => task.id === id)
    if (index < 0 || this.tasks[index]!.status !== 'queued') return false
    const [task] = this.tasks.splice(index, 1)
    this.tasks.push(task!)
    this.persist()
    return true
  }

  list(): GenerationTask[] {
    return this.tasks.map(task => this.snapshot(task))
  }

  /**
   * Bounded poll payload: active tasks plus the newest terminal summaries.
   * Image data and completed results are intentionally omitted.
   */
  summaries(terminalLimit = 100): GenerationTaskSummary[] {
    const limit = Math.max(0, Math.floor(terminalLimit))
    const active = this.tasks.filter(task => task.status === 'queued' || task.status === 'running')
    const terminal = this.tasks.filter(task => task.status !== 'queued' && task.status !== 'running').slice(0, limit)
    const selected = new Set([...active, ...terminal].map(task => task.id))
    return this.tasks.filter(task => selected.has(task.id)).map(task => this.summary(task))
  }

  get(id: string): GenerationTask | undefined {
    const task = this.tasks.find(item => item.id === id)
    return task === undefined ? undefined : this.snapshot(task)
  }

  /**
   * Restore queued/running tasks saved before a host restart. Restored tasks
   * are treated as queued (no upstream connection survived), preserving their
   * ids/order; a persisted paused flag prevents unexpected automatic starts.
   */
  restore(state: { paused: boolean; tasks: ReadonlyArray<{ id: string; request: GenerateRequest; createdAt: number }> }): number {
    this.paused = state.paused
    const known = new Set(this.tasks.map(task => task.id))
    const incoming = state.tasks
      .filter(task => !known.has(task.id))
      .slice()
      .sort((a, b) => a.createdAt - b.createdAt)
    for (const task of incoming) {
      this.tasks.push({ id: task.id, request: { ...task.request }, status: 'queued', createdAt: task.createdAt })
      known.add(task.id)
    }
    this.tasks.sort((a, b) => b.createdAt - a.createdAt)
    this.persist()
    this.drain()
    return incoming.length
  }

  /** Observe queue state changes. Listener failures never disrupt generation. */
  subscribe(listener: GenerationTaskListener): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  submit(request: GenerateRequest): GenerationTask {
    const task: GenerationTask = { id: randomUUID(), request: { ...request }, status: 'queued', createdAt: Date.now() }
    this.tasks.unshift(task)
    this.publish(task)
    this.drain()
    return this.snapshot(task)
  }

  cancel(id: string): GenerationTask | undefined {
    const task = this.tasks.find(item => item.id === id)
    if (task === undefined || task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') return task
    task.status = 'cancelled'
    task.finishedAt = Date.now()
    this.controllers.get(id)?.abort()
    this.publish(task)
    this.pruneTerminal()
    this.drain()
    return this.snapshot(task)
  }

  retry(id: string): GenerationTask | undefined {
    const previous = this.tasks.find(item => item.id === id)
    return previous === undefined ? undefined : this.submit(previous.request)
  }

  /** Start queued tasks while capacity remains. Plain submissions and
   * comparison batches alike run in parallel up to the host-wide limit, so one
   * slow upstream can no longer hold back unrelated generations. */
  private drain(): void {
    if (this.paused) return
    while (this.running < this.limit) {
      // The task array is newest-submission-first for the UI; start the
      // oldest queued submission first so a single worker preserves FIFO
      // completion order instead of starving earlier requests.
      const task = this.tasks.findLast(item => item.status === 'queued')
      if (task === undefined) return
      this.running += 1
      void this.runTask(task).finally(() => {
        this.running -= 1
        this.drain()
      })
    }
  }

  private async runTask(task: GenerationTask): Promise<void> {
    task.status = 'running'
    task.startedAt = Date.now()
    this.publish(task)
    const controller = new AbortController()
    this.controllers.set(task.id, controller)
    try {
      const result = await this.run(task.request, controller.signal, task.id)
      if (!isCancelled(task)) {
        task.status = 'completed'
        task.result = result
        task.finishedAt = Date.now()
        this.publish(task)
        this.pruneTerminal()
      }
    } catch (error) {
      if (!isCancelled(task)) {
        task.status = 'failed'
        task.error = error instanceof Error ? error.message : String(error)
        task.finishedAt = Date.now()
        this.publish(task)
        this.pruneTerminal()
      }
    } finally {
      this.controllers.delete(task.id)
    }
  }

  /**
   * Drop terminal tasks beyond the retention window, keeping the most
   * recently finished ones. Active tasks are never touched; a dropped id
   * simply stops appearing in summaries and answers `undefined` from `get`,
   * which the panel already treats the same way as a task pushed out of the
   * bounded poll feed.
   */
  private pruneTerminal(): void {
    const terminal: number[] = []
    for (let index = 0; index < this.tasks.length; index++) {
      const task = this.tasks[index]!
      if (task.status !== 'queued' && task.status !== 'running') terminal.push(index)
    }
    if (terminal.length === 0) return
    // Oldest finished first. The tasks array is newest-submission-first, so
    // the reversed index run breaks full timestamp ties toward dropping the
    // oldest submissions (never the task that just finished on screen).
    const finishedAtOf = (index: number): number => {
      const task = this.tasks[index]!
      return task.finishedAt ?? task.createdAt
    }
    const ordered = terminal.reverse().sort((a, b) =>
      (finishedAtOf(a) - finishedAtOf(b)) || (this.tasks[a]!.createdAt - this.tasks[b]!.createdAt))
    const drop = new Set(ordered.length > RETAINED_TERMINAL_TASKS
      ? ordered.slice(0, ordered.length - RETAINED_TERMINAL_TASKS)
      : [])
    let bytes = ordered.reduce((total, index) => total + (drop.has(index) ? 0 : resultBytes(this.tasks[index]!)), 0)
    for (const index of ordered) {
      // Keep the newest completion retrievable even for one oversized batch.
      if (bytes <= this.maxTerminalResultBytes || index === ordered.at(-1)) break
      if (drop.has(index)) continue
      bytes -= resultBytes(this.tasks[index]!)
      drop.add(index)
    }
    for (let index = this.tasks.length - 1; index >= 0; index--) {
      if (drop.has(index)) this.tasks.splice(index, 1)
    }
  }

  private publish(task: GenerationTask): void {
    const snapshot = this.snapshot(task)
    for (const listener of this.listeners) {
      try {
        listener(snapshot)
      } catch {
        // Observers must not be able to interrupt the queue pump.
      }
    }
    this.persist()
  }

  private persist(): void {
    if (this.persistence === undefined) return
    try {
      this.persistence(this.tasks, this.paused)
    } catch {
      // Persistence is best effort; a full disk must not stop generation.
    }
  }

  private summary(task: GenerationTask): GenerationTaskSummary {
    const request = { ...task.request }
    delete request.image
    delete request.images
    delete request.mask
    // Reference names grow exponentially on legacy entries; the poll feed is
    // a status channel, not a display-name channel.
    delete request.refName
    return {
      id: task.id,
      request,
      status: task.status,
      createdAt: task.createdAt,
      ...task.startedAt === undefined ? {} : { startedAt: task.startedAt },
      ...task.finishedAt === undefined ? {} : { finishedAt: task.finishedAt },
      ...task.error === undefined ? {} : { error: task.error },
      resultAvailable: task.result !== undefined,
    }
  }

  private snapshot(task: GenerationTask): GenerationTask {
    return {
      ...task,
      request: { ...task.request },
      ...task.result === undefined ? {} : { result: task.result },
    }
  }
}
