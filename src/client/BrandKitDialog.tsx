import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import { brandKitSummary, loadBrandKits, type BrandKit } from './brand-kit.ts'
import css from './brand-kit-dialog.module.css'

/**
 * Composer picker. Reads the browser-local list on open and appends the chosen
 * kit to the prompt; the caller owns the prompt and closes this dialog after
 * the append.
 */
export function BrandKitDialog({ onApply, onClose }: {
  onApply: (kit: BrandKit) => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [kits] = useState<BrandKit[]>(() => loadBrandKits(window.localStorage))

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const apply = (kit: BrandKit): void => {
    onApply(kit)
    onClose()
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.form}>
        <h2 id={heading}>{tt('brandKit.title')}</h2>
        <p className={css.hint}>{tt('brandKit.openHint')}</p>
        {kits.length === 0
          ? <p className={css.empty}>{tt('brandKit.empty')}</p>
          : (
            <ul className={css.list}>
              {[...kits].sort((left, right) => right.updatedAt - left.updatedAt).map(kit => (
                <li key={kit.id} className={css.item}>
                  <div className={css.itemText}>
                    <strong className={css.itemName}>{kit.name}</strong>
                    {brandKitSummary(kit) === '' ? null : <span className={css.itemSummary}>{brandKitSummary(kit)}</span>}
                    {kit.colors.length === 0 ? null : (
                      <span className={css.swatches} aria-hidden="true">
                        {kit.colors.map(color => <span key={color} className={css.swatch} style={{ backgroundColor: color }} />)}
                      </span>
                    )}
                  </div>
                  <button type="button" className={css.apply} onClick={() => { apply(kit) }}>{tt('brandKit.apply')}</button>
                </li>
              ))}
            </ul>
          )}
        <footer>
          <button type="button" onClick={onClose}>{tt('brandKit.close')}</button>
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
