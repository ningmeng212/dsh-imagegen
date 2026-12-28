import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import { REPAIR_PRESETS, type RepairPreset } from './repair.ts'
import css from './repair-dialog.module.css'

export function RepairDialog({ src, onApply, onClose }: {
  src: string
  onApply: (preset: RepairPreset) => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [presetId, setPresetId] = useState<RepairPreset['id']>(REPAIR_PRESETS[0]!.id)
  const preset = REPAIR_PRESETS.find(item => item.id === presetId) ?? REPAIR_PRESETS[0]!

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <form className={css.form} onSubmit={event => { event.preventDefault(); onApply(preset) }}>
        <h2 id={heading}>{tt('repair.title')}</h2>
        <p className={css.hint}>{tt('repair.hint')}</p>
        <img className={css.preview} src={src} alt="" />
        <fieldset>
          <legend>{tt('repair.choose')}</legend>
          <div className={css.presets}>
            {REPAIR_PRESETS.map(item => (
              <button key={item.id} type="button" className={css.preset} data-active={item.id === preset.id || undefined}
                aria-pressed={item.id === preset.id} onClick={() => { setPresetId(item.id) }}>
                <strong>{tt(item.labelKey)}</strong>
                <small>{tt(item.descriptionKey)}</small>
              </button>
            ))}
          </div>
        </fieldset>
        <footer>
          <button type="button" onClick={onClose}>{tt('mask.cancel')}</button>
          <button type="submit" className={css.primary}>{tt('repair.apply')}</button>
        </footer>
      </form>
    </dialog>,
    document.body,
  )
}
