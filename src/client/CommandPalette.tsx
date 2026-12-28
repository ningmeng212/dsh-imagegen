import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { filterCommandPalette, firstEnabledCommand, moveCommandIndex, type CommandPaletteItem } from './command-palette.ts'
import css from './command-palette.module.css'

export function CommandPalette({ open, items, onClose, placeholder, emptyText, footer }: {
  open: boolean
  items: CommandPaletteItem[]
  onClose: () => void
  placeholder: string
  emptyText: string
  footer: string
}): React.JSX.Element | null {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const filtered = useMemo(() => filterCommandPalette(items, query), [items, query])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    if (!open) return
    const selected = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    selected?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); onClose() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const select = (item: CommandPaletteItem | undefined): void => {
    if (item === undefined || item.disabled === true) return
    onClose()
    item.run()
  }

  return createPortal(<div className={css.overlay} onPointerDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={dialogRef} className={css.dialog} role="dialog" aria-modal="true" aria-label={placeholder} data-command-palette="">
      <input
        ref={inputRef}
        className={css.input}
        value={query}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-controls="dsh-imagegen-command-list"
        aria-activedescendant={filtered[active] ? `dsh-command-${filtered[active].id}` : undefined}
        onChange={event => {
          const next = event.target.value
          setQuery(next)
          setActive(firstEnabledCommand(filterCommandPalette(items, next)))
        }}
        onKeyDown={event => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => moveCommandIndex(index, 1, filtered.length)) }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => moveCommandIndex(index, -1, filtered.length)) }
          else if (event.key === 'Enter') { event.preventDefault(); select(filtered[active]) }
        }}
      />
      {filtered.length === 0
        ? <p className={css.empty}>{emptyText}</p>
        : <div ref={listRef} id="dsh-imagegen-command-list" className={css.list} role="listbox">
          {filtered.map((item, index) => <button
            key={item.id}
            id={`dsh-command-${item.id}`}
            type="button"
            role="option"
            aria-selected={index === active}
            disabled={item.disabled}
            className={css.item}
            data-command-id={item.id}
            onMouseEnter={() => { if (item.disabled !== true) setActive(index) }}
            onClick={() => select(item)}
          >
            <span className={css.label}>{item.label}</span>
            <span className={css.meta}>
              {item.shortcut !== undefined ? <kbd>{item.shortcut}</kbd> : null}
              <small>{item.group}</small>
            </span>
          </button>)}
        </div>}
      <footer className={css.footer}>{footer}</footer>
    </div>
  </div>, document.body)
}
