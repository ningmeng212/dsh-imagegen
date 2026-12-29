/** Pure helpers for presenting product sets in the history column. */

export interface EcommerceProjectEntry {
  id: string
  workflow?: string
  projectId?: string
  model: string
}

/** Every persisted row belonging to one product set, regardless of filters. */
export function ecommerceProjectEntries<T extends EcommerceProjectEntry>(entries: T[], projectId: string): T[] {
  return entries.filter(entry => entry.workflow === 'ecommerce' && entry.projectId === projectId)
}

/** A product set is one result set, not a thread of editable versions. */
export function historyGroupHasVersions(group: { kind: string; entries: readonly unknown[] }): boolean {
  return group.kind !== 'project' && group.entries.length > 1
}

/** Widen a single product row (or a filtered group) back to its full set. */
export function fullEcommerceProjectGroup<T extends EcommerceProjectEntry, G extends { entries: T[]; models: string[] }>(
  group: G,
  history: T[],
): G {
  const projectId = group.entries[0]?.projectId
  if (projectId === undefined || projectId === '') return group
  const entries = ecommerceProjectEntries(history, projectId)
  if (entries.length === 0) return group
  return { ...group, entries, models: [...new Set(entries.map(entry => entry.model))] }
}
