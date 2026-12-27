/**
 * Host-persisted prompt versions. Every generation records the prompt that
 * produced it (deduplicated by exact text and capped), and the prompt editor
 * can list, restore or delete those versions. Framework-free so tests and the
 * route layer can drive it directly.
 */

import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import type { PromptVersion, PromptVersionInput } from './protocol.ts'

/** How many distinct prompt versions are retained. */
export const PROMPT_HISTORY_LIMIT = 100

function indexFile(root: string): string { return path.join(root, 'prompts.json') }

let pendingMutation: Promise<unknown> = Promise.resolve()
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const next = pendingMutation.then(operation, operation)
  pendingMutation = next.then(() => undefined, () => undefined)
  return next
}

function validEntry(value: unknown): value is PromptVersion {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const row = value as Record<string, unknown>
  return typeof row.id === 'string' && typeof row.text === 'string' && row.text.trim() !== ''
    && typeof row.createdAt === 'number' && Number.isFinite(row.createdAt)
    && typeof row.lastUsedAt === 'number' && Number.isFinite(row.lastUsedAt)
    && typeof row.uses === 'number' && Number.isFinite(row.uses)
}

async function readVersions(root: string): Promise<PromptVersion[]> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(indexFile(root), 'utf8'))
    if (!Array.isArray(parsed)) return []
    return parsed.filter(validEntry).map(row => ({
      id: row.id,
      text: row.text,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      uses: Math.max(0, Math.trunc(row.uses)),
      ...row.model === undefined ? {} : { model: row.model },
      ...row.mode === undefined ? {} : { mode: row.mode },
    }))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    return []
  }
}

async function writeVersions(root: string, versions: PromptVersion[]): Promise<void> {
  await fs.mkdir(root, { recursive: true })
  const target = indexFile(root)
  const temp = `${target}.${randomUUID()}.tmp`
  await fs.writeFile(temp, JSON.stringify(versions, null, 2), 'utf8')
  await fs.rename(temp, target)
}

/** List prompt versions, most recently used first. */
export async function listPromptHistory(root = imageDataRoot()): Promise<PromptVersion[]> {
  const versions = await readVersions(root)
  return versions.sort((a, b) => b.lastUsedAt - a.lastUsedAt)
}

/** Record one prompt use (or manual save): deduplicates and promotes to top. */
export async function recordPromptHistory(input: PromptVersionInput, root = imageDataRoot(), now = Date.now()): Promise<PromptVersion[]> {
  const text = input.text.trim()
  if (text === '') return await listPromptHistory(root)
  return await mutate(async () => {
    const versions = await readVersions(root)
    const existing = versions.find(version => version.text === text)
    let next: PromptVersion
    if (existing !== undefined) {
      next = {
        ...existing,
        lastUsedAt: now,
        uses: existing.uses + 1,
        ...input.model === undefined || input.model === '' ? {} : { model: input.model },
        ...input.mode === undefined || input.mode === '' ? {} : { mode: input.mode },
      }
    } else {
      next = {
        id: randomUUID(),
        text,
        createdAt: now,
        lastUsedAt: now,
        uses: 1,
        ...input.model === undefined || input.model === '' ? {} : { model: input.model },
        ...input.mode === undefined || input.mode === '' ? {} : { mode: input.mode },
      }
    }
    const nextVersions = [next, ...versions.filter(version => version.id !== next.id)]
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .slice(0, PROMPT_HISTORY_LIMIT)
    await writeVersions(root, nextVersions)
    return nextVersions
  })
}

/** Remove one saved prompt version. */
export async function removePromptHistory(id: string, root = imageDataRoot()): Promise<PromptVersion[]> {
  if (id === '') return await listPromptHistory(root)
  return await mutate(async () => {
    const versions = await readVersions(root)
    const next = versions.filter(version => version.id !== id)
    await writeVersions(root, next)
    return next
  })
}

/** Forget every saved prompt version. */
export async function clearPromptHistory(root = imageDataRoot()): Promise<void> {
  await mutate(async () => { await writeVersions(root, []) })
}
