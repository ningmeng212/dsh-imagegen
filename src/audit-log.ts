/**
 * Team audit log: a compact, append-only record of owner and gateway actions
 * (settings changes, API keys, remote invites, deletions, backup restore,
 * image-bed publishing). Stored as `audit.json` under the data root and capped
 * at AUDIT_MAX_EVENTS entries (oldest dropped). Never stores prompts, API
 * keys or image bytes.
 */

import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import type { AuditActor, AuditEvent } from './protocol.ts'

export const AUDIT_FILE = 'audit.json'
export const AUDIT_MAX_EVENTS = 1000
export const AUDIT_DETAIL_MAX = 500

let pendingMutation: Promise<unknown> = Promise.resolve()

/** Serialize mutations so concurrent writes cannot lose audit entries. */
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingMutation.then(operation, operation)
  pendingMutation = next.then(() => undefined, () => undefined)
  return next
}

function auditPath(root: string): string {
  return path.join(root, AUDIT_FILE)
}

function recordOf(value: unknown): AuditEvent | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || raw.id === '') return undefined
  if (typeof raw.at !== 'number' || !Number.isFinite(raw.at)) return undefined
  if (typeof raw.action !== 'string' || raw.action === '') return undefined
  const actor: AuditActor = raw.actor === 'remote' || raw.actor === 'gateway' || raw.actor === 'guest' || raw.actor === 'agent'
    ? raw.actor
    : 'local'
  const detail = typeof raw.detail === 'string' && raw.detail !== '' ? raw.detail.slice(0, AUDIT_DETAIL_MAX) : undefined
  return {
    id: raw.id,
    at: raw.at,
    actor,
    action: raw.action,
    ...detail === undefined ? {} : { detail },
  }
}

async function readEvents(root: string): Promise<AuditEvent[]> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(auditPath(root), 'utf8'))
    const entries = Array.isArray(parsed)
      ? parsed
      : parsed !== null && typeof parsed === 'object' && Array.isArray((parsed as { events?: unknown }).events)
        ? (parsed as { events: unknown[] }).events
        : []
    const events: AuditEvent[] = []
    for (const entry of entries) {
      const event = recordOf(entry)
      if (event !== undefined) events.push(event)
    }
    return events
  } catch {
    return []
  }
}

async function writeEvents(root: string, events: AuditEvent[]): Promise<void> {
  await fs.mkdir(root, { recursive: true })
  const target = auditPath(root)
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(temporary, JSON.stringify({ version: 1, events }, undefined, 2), 'utf8')
  await fs.rename(temporary, target)
}

/** List audit events, newest first. */
export async function listAuditEvents(root = imageDataRoot(), limit = AUDIT_MAX_EVENTS): Promise<AuditEvent[]> {
  const events = await readEvents(root)
  const cap = Math.max(1, Math.min(Math.floor(limit), AUDIT_MAX_EVENTS))
  return events.slice(-cap).reverse()
}

/** Append one audit event and drop the oldest beyond the cap. */
export async function appendAuditEvent(
  input: { actor: AuditActor; action: string; detail?: string },
  root = imageDataRoot(),
): Promise<AuditEvent> {
  return await mutate(async () => {
    const events = await readEvents(root)
    const detail = typeof input.detail === 'string' && input.detail !== '' ? input.detail.slice(0, AUDIT_DETAIL_MAX) : undefined
    const event: AuditEvent = {
      id: randomBytes(8).toString('hex'),
      at: Date.now(),
      actor: input.actor,
      action: input.action,
      ...detail === undefined ? {} : { detail },
    }
    events.push(event)
    const kept = events.length > AUDIT_MAX_EVENTS ? events.slice(events.length - AUDIT_MAX_EVENTS) : events
    await writeEvents(root, kept)
    return event
  })
}

/** Clear the audit log and report how many entries were removed. */
export async function clearAuditEvents(root = imageDataRoot()): Promise<number> {
  return await mutate(async () => {
    const events = await readEvents(root)
    await writeEvents(root, [])
    return events.length
  })
}
