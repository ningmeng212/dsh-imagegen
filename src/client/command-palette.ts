export interface CommandPaletteItem {
  id: string
  group: string
  label: string
  keywords?: string
  shortcut?: string
  disabled?: boolean
  run: () => void
}

/** Lowercase and collapse whitespace so "生成 面板" matches "生成面板". */
export function normalizeCommandQuery(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Every whitespace-separated term must match the group, label, or keywords. */
export function filterCommandPalette(items: CommandPaletteItem[], query: string): CommandPaletteItem[] {
  const normalized = normalizeCommandQuery(query)
  if (normalized === '') return items
  const terms = normalized.split(' ')
  return items.filter(item => {
    const haystack = `${item.group} ${item.label} ${item.keywords ?? ''}`.toLowerCase()
    return terms.every(term => haystack.includes(term))
  })
}

/** Wrap keyboard navigation inside the current result list. */
export function moveCommandIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0
  const start = Number.isFinite(current) ? Math.max(0, Math.min(length - 1, Math.trunc(current))) : 0
  return (start + delta + length) % length
}

export function firstEnabledCommand(items: CommandPaletteItem[]): number {
  const index = items.findIndex(item => item.disabled !== true)
  return index < 0 ? 0 : index
}
