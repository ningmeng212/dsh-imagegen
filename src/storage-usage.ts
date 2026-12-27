/**
 * Local data-directory disk usage, grouped by what owns each file. Scans the
 * host imagegen root (history images/refs, gallery, thumbnails, canvas,
 * templates, prompt versions, recipes) and reports byte/file counts for the
 * storage-governance panel.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { imageDataRoot } from './image-storage-path.ts'
import type { StorageUsage, StorageUsageCategory, StorageUsageCategoryId } from './protocol.ts'

export type { StorageUsage, StorageUsageCategory, StorageUsageCategoryId } from './protocol.ts'

const CATEGORY_ORDER: readonly StorageUsageCategoryId[] = ['history', 'gallery', 'thumbs', 'canvas', 'templates', 'prompts', 'recipes', 'other']

function categoryOf(relativePath: string): StorageUsageCategoryId {
  const first = relativePath.split(path.sep)[0] ?? ''
  if (first === 'images' || first === 'refs') return 'history'
  if (first === 'index.json' || first === 'categories.json' || first === 'trash.json') return 'history'
  if (first === 'gallery') return 'gallery'
  if (first === 'thumbs') return 'thumbs'
  if (first === 'canvas') return 'canvas'
  if (first === 'templates') return 'templates'
  if (first === 'prompts.json') return 'prompts'
  if (first === 'recipes.json') return 'recipes'
  return 'other'
}

async function scanDir(root: string, current: string, acc: Map<StorageUsageCategoryId, { bytes: number; files: number }>): Promise<void> {
  let entries
  try {
    entries = await fs.readdir(current, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const full = path.join(current, entry.name)
    if (entry.isDirectory()) {
      await scanDir(root, full, acc)
      continue
    }
    if (!entry.isFile()) continue
    let size = 0
    try {
      size = (await fs.stat(full)).size
    } catch {
      continue
    }
    const relative = path.relative(root, full)
    const id = categoryOf(relative)
    const bucket = acc.get(id) ?? { bytes: 0, files: 0 }
    bucket.bytes += size
    bucket.files += 1
    acc.set(id, bucket)
  }
}

/** Measure the imagegen data root. Missing directories report zeroes. */
export async function computeStorageUsage(root = imageDataRoot()): Promise<StorageUsage> {
  const acc = new Map<StorageUsageCategoryId, { bytes: number; files: number }>()
  await scanDir(root, root, acc)
  const categories = CATEGORY_ORDER.map(id => ({
    id,
    bytes: acc.get(id)?.bytes ?? 0,
    files: acc.get(id)?.files ?? 0,
  }))
  return {
    root,
    totalBytes: categories.reduce((sum, category) => sum + category.bytes, 0),
    totalFiles: categories.reduce((sum, category) => sum + category.files, 0),
    categories,
    updatedAt: Date.now(),
  }
}
