/** Durable snapshot for active generation tasks, stored beside history/images. */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { GenerateRequest, GenerationTask } from './protocol.ts'

export const TASK_QUEUE_FILE = 'task-queue.json'
export const TASK_QUEUE_VERSION = 1
export const MAX_PERSISTED_TASKS = 100
export const MAX_PERSISTED_BYTES = 64 * 1024 * 1024

export type PersistedGenerationTaskStatus = 'queued'

export interface PersistedGenerationTask {
  id: string
  request: GenerateRequest
  status: PersistedGenerationTaskStatus
  createdAt: number
}

export interface PersistedTaskQueueState {
  version: typeof TASK_QUEUE_VERSION
  savedAt: string
  paused: boolean
  tasks: PersistedGenerationTask[]
}

export interface LoadedTaskQueue {
  paused: boolean
  tasks: PersistedGenerationTask[]
  skipped: number
  corrupted: boolean
}

export interface TaskQueueLimits {
  maxTasks?: number
  maxBytes?: number
}

export function taskQueueFilePath(root: string): string {
  return path.join(root, TASK_QUEUE_FILE)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isGenerateRequest(value: unknown): value is GenerateRequest {
  if (!isRecord(value)) return false
  if (value.mode !== 'generate' && value.mode !== 'edit') return false
  if (typeof value.model !== 'string' || typeof value.prompt !== 'string') return false
  if (typeof value.size !== 'string' || typeof value.quality !== 'string') return false
  if (typeof value.detail !== 'string' || typeof value.n !== 'number' || !Number.isFinite(value.n)) return false
  for (const field of ['image', 'images', 'mask']) {
    const image = value[field]
    if (field === 'images') {
      if (image !== undefined && (!Array.isArray(image) || image.some(item => typeof item !== 'string'))) return false
    } else if (image !== undefined && typeof image !== 'string') {
      return false
    }
  }
  return true
}

function isPersistedTask(value: unknown): value is PersistedGenerationTask {
  if (!isRecord(value)) return false
  if (typeof value.id !== 'string' || value.id.trim() === '' || value.id.length > 128) return false
  if (typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt) || value.createdAt < 0) return false
  return isGenerateRequest(value.request)
}

/** Copy an active task into the small, result-free shape written to disk. */
function persistedTask(task: GenerationTask): PersistedGenerationTask {
  return {
    id: task.id,
    request: { ...task.request },
    status: 'queued',
    createdAt: task.createdAt,
  }
}

/** Cheap pre-check so a request with huge base64 references is skipped before stringifying it. */
function requestByteEstimate(request: GenerateRequest): number {
  let bytes = 512
  if (request.image !== undefined) bytes += request.image.length
  if (request.mask !== undefined) bytes += request.mask.length
  if (request.images !== undefined) bytes += request.images.reduce((total, image) => total + image.length, 0)
  return bytes
}

/** Only queued/running work is durable; terminal results already live in history. */
export function activeTaskSnapshot(tasks: readonly GenerationTask[]): GenerationTask[] {
  return tasks.filter(task => task.status === 'queued' || task.status === 'running')
}

export function serializeTaskQueue(
  tasks: readonly GenerationTask[],
  paused: boolean,
  options: TaskQueueLimits & { now?: Date } = {},
): string {
  const maxTasks = Math.max(1, options.maxTasks ?? MAX_PERSISTED_TASKS)
  const maxBytes = Math.max(0, options.maxBytes ?? MAX_PERSISTED_BYTES)
  const active = activeTaskSnapshot(tasks)
    .filter(task => task.status === 'queued' || task.status === 'running')
    .sort((a, b) => a.createdAt - b.createdAt)
  const selected: PersistedGenerationTask[] = []
  let bytes = 2
  for (const task of active) {
    if (selected.length >= maxTasks) break
    if (bytes + requestByteEstimate(task.request) > maxBytes) continue
    const item = persistedTask(task)
    const size = Buffer.byteLength(JSON.stringify(item), 'utf8') + 1
    if (bytes + size > maxBytes) continue
    selected.push(item)
    bytes += size
  }
  const state: PersistedTaskQueueState = {
    version: TASK_QUEUE_VERSION,
    savedAt: (options.now ?? new Date()).toISOString(),
    paused,
    tasks: selected,
  }
  return JSON.stringify(state, null, 2)
}

export function decodeTaskQueue(text: string): LoadedTaskQueue {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { paused: false, tasks: [], skipped: 0, corrupted: true }
  }
  if (!isRecord(parsed) || parsed.version !== TASK_QUEUE_VERSION || !Array.isArray(parsed.tasks)) {
    return { paused: false, tasks: [], skipped: 0, corrupted: true }
  }
  const seen = new Set<string>()
  const tasks: PersistedGenerationTask[] = []
  let skipped = 0
  for (const candidate of parsed.tasks) {
    if (!isPersistedTask(candidate) || seen.has(candidate.id)) {
      skipped += 1
      continue
    }
    seen.add(candidate.id)
    tasks.push({
      id: candidate.id,
      request: candidate.request,
      status: 'queued',
      createdAt: candidate.createdAt,
    })
  }
  tasks.sort((a, b) => a.createdAt - b.createdAt)
  return { paused: parsed.paused === true, tasks, skipped, corrupted: false }
}

/** Atomic JSON store for the active queue; failures never break generation. */
export class TaskQueueStore {
  private readonly file: string | (() => string)
  private readonly maxTasks: number
  private readonly maxBytes: number

  constructor(file: string | (() => string), limits: TaskQueueLimits = {}) {
    this.file = file
    this.maxTasks = limits.maxTasks ?? MAX_PERSISTED_TASKS
    this.maxBytes = limits.maxBytes ?? MAX_PERSISTED_BYTES
  }

  private filePath(): string {
    return typeof this.file === 'function' ? this.file() : this.file
  }

  load(): LoadedTaskQueue {
    try {
      const file = this.filePath()
      if (!existsSync(file)) return { paused: false, tasks: [], skipped: 0, corrupted: false }
      return decodeTaskQueue(readFileSync(file, 'utf8'))
    } catch {
      return { paused: false, tasks: [], skipped: 0, corrupted: true }
    }
  }

  save(tasks: readonly GenerationTask[], paused: boolean, now = new Date()): void {
    const file = this.filePath()
    const directory = path.dirname(file)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const data = serializeTaskQueue(tasks, paused, { maxTasks: this.maxTasks, maxBytes: this.maxBytes, now })
    const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
    try {
      writeFileSync(temporary, data, { encoding: 'utf8', mode: 0o600 })
      renameSync(temporary, file)
    } catch (error) {
      try { rmSync(temporary, { force: true }) } catch { /* best effort */ }
      throw error
    }
  }
}
