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
      ...row.favorite === true ? { favorite: true } : {},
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

/** Favorites stay pinned on top; the rest sort by most recent use. */
function sortVersions(versions: PromptVersion[]): PromptVersion[] {
  return [...versions].sort((a, b) => {
    const pinned = Number(b.favorite === true) - Number(a.favorite === true)
    return pinned !== 0 ? pinned : b.lastUsedAt - a.lastUsedAt
  })
}

/** Trim old versions without ever evicting a pinned favorite. */
function trimVersions(versions: PromptVersion[]): PromptVersion[] {
  const sorted = sortVersions(versions)
  const favorites = sorted.filter(version => version.favorite === true)
  const recent = sorted.filter(version => version.favorite !== true).slice(0, Math.max(0, PROMPT_HISTORY_LIMIT - favorites.length))
  return sortVersions([...favorites, ...recent])
}

/** List prompt versions, most recently used first. */
export async function listPromptHistory(root = imageDataRoot()): Promise<PromptVersion[]> {
  return sortVersions(await readVersions(root))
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
    const nextVersions = trimVersions([next, ...versions.filter(version => version.id !== next.id)])
    await writeVersions(root, nextVersions)
    return nextVersions
  })
}

/** Pin or unpin one saved prompt version. */
export async function setPromptFavorite(id: string, favorite: boolean, root = imageDataRoot()): Promise<PromptVersion[]> {
  if (id === '') return await listPromptHistory(root)
  return await mutate(async () => {
    const versions = await readVersions(root)
    const next = trimVersions(versions.map(version => {
      if (version.id !== id) return version
      if (!favorite) {
        const { favorite: _favorite, ...rest } = version
        return rest
      }
      return { ...version, favorite: true }
    }))
    await writeVersions(root, next)
    return next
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
