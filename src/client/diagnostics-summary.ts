/** Aggregate the recorded upstream attempts and task queue for the self-check panel. */
import type { DiagnosticEntry, GenerationTaskSummary } from '../protocol.ts'

export interface DiagnosticsChannelSummary {
  channel: string
  attempts: number
  failures: number
  averageDurationMs: number | null
}

export interface DiagnosticsRecentFailure {
  id: string
  at: number
  phase: string
  channel: string
  model: string
  message: string
}

export interface DiagnosticsSelfCheck {
  attempts: number
  failures: number
  successRate: number | null
  averageDurationMs: number | null
  byChannel: DiagnosticsChannelSummary[]
  tasks: {
    total: number
    active: number
    failed: number
    completed: number
    averageWaitMs: number | null
    averageRunMs: number | null
  }
  recentFailures: DiagnosticsRecentFailure[]
}

function average(values: number[]): number | null {
  const valid = values.filter(value => Number.isFinite(value) && value >= 0)
  if (valid.length === 0) return null
  return Math.round(valid.reduce((sum, value) => sum + value, 0) / valid.length)
}

export function diagnosticAttemptFailed(entry: DiagnosticEntry): boolean {
  if (entry.errorCode !== undefined && entry.errorCode !== '') return true
  if (entry.failureCode !== undefined && entry.failureCode !== '') return true
  return entry.status !== undefined && entry.status >= 400
}

export function summarizeDiagnostics(entries: DiagnosticEntry[], tasks: GenerationTaskSummary[]): DiagnosticsSelfCheck {
  const attempts = entries.length
  const failedEntries = entries.filter(diagnosticAttemptFailed)
  const ordered = [...entries].sort((left, right) => right.at - left.at)
  const channels = new Map<string, { attempts: number; failures: number; durations: number[] }>()
  for (const entry of entries) {
    const key = entry.channel.trim() === '' ? '—' : entry.channel
    const bucket = channels.get(key) ?? { attempts: 0, failures: 0, durations: [] }
    bucket.attempts += 1
    if (diagnosticAttemptFailed(entry)) bucket.failures += 1
    if (Number.isFinite(entry.durationMs)) bucket.durations.push(entry.durationMs)
    channels.set(key, bucket)
  }
  const activeTasks = tasks.filter(task => task.status === 'queued' || task.status === 'running')
  const failedTasks = tasks.filter(task => task.status === 'failed')
  const completedTasks = tasks.filter(task => task.status === 'completed')
  const waits = tasks.flatMap(task => task.startedAt !== undefined && task.createdAt > 0 ? [task.startedAt - task.createdAt] : [])
  const runs = tasks.flatMap(task => task.finishedAt !== undefined && task.startedAt !== undefined ? [task.finishedAt - task.startedAt] : [])
  return {
    attempts,
    failures: failedEntries.length,
    successRate: attempts === 0 ? null : Math.round(((attempts - failedEntries.length) / attempts) * 100),
    averageDurationMs: average(entries.map(entry => entry.durationMs)),
    byChannel: [...channels.entries()].map(([channel, bucket]) => ({
      channel,
      attempts: bucket.attempts,
      failures: bucket.failures,
      averageDurationMs: average(bucket.durations),
    })).sort((left, right) => right.attempts - left.attempts || right.failures - left.failures),
    tasks: {
      total: tasks.length,
      active: activeTasks.length,
      failed: failedTasks.length,
      completed: completedTasks.length,
      averageWaitMs: average(waits),
      averageRunMs: average(runs),
    },
    recentFailures: [
      ...failedEntries.map(entry => ({ id: entry.id, at: entry.at, phase: entry.phase, channel: entry.channel, model: entry.model, message: entry.message })),
      ...failedTasks.map(task => ({ id: task.id, at: task.finishedAt ?? task.createdAt, phase: 'task', channel: task.request.channel ?? task.request.channelId ?? '', model: task.request.model, message: task.error ?? '' })),
    ].sort((left, right) => right.at - left.at).slice(0, 5),
  }
}
