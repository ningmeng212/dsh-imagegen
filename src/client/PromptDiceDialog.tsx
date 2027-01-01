import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Dices, Lock, LockOpen } from 'lucide-react'
import { tt } from './helpers.ts'
import type { ImageGenKey } from './locales.ts'
import { DICE_CATEGORIES, dicePrompt, rollDice, type DiceCategoryId, type DiceLocks, type DiceRoll } from './prompt-dice.ts'
import css from './prompt-dice-dialog.module.css'

const CATEGORY_LABELS: Record<DiceCategoryId, ImageGenKey> = {
  subject: 'promptDice.category.subject',
  style: 'promptDice.category.style',
  scene: 'promptDice.category.scene',
  lighting: 'promptDice.category.lighting',
  camera: 'promptDice.category.camera',
  palette: 'promptDice.category.palette',
}

export function PromptDiceDialog({ prompt, onApply, onClose }: {
  prompt: string
  onApply: (text: string, mode: 'insert' | 'replace') => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [roll, setRoll] = useState<DiceRoll>(() => rollDice())
  const [locks, setLocks] = useState<DiceLocks>({})
  const text = dicePrompt(roll)

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const reroll = (): void => { setRoll(previous => rollDice(Math.random, previous, locks)) }
  const toggleLock = (id: DiceCategoryId): void => { setLocks(previous => ({ ...previous, [id]: previous[id] !== true })) }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading} data-prompt-dice-dialog=""
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <form className={css.form} onSubmit={event => { event.preventDefault(); onApply(text, 'insert'); onClose() }}>
        <h2 id={heading}><Dices size={17} aria-hidden="true" /> {tt('promptDice.open')}</h2>
        <p className={css.hint}>{tt('promptDice.hint')}</p>
        <ul className={css.categories}>
          {DICE_CATEGORIES.map(category => {
            const locked = locks[category.id] === true
            return (
              <li key={category.id} className={css.category} data-dice-category={category.id}>
                <div className={css.categoryHead}>
                  <span className={css.categoryLabel}>{tt(CATEGORY_LABELS[category.id])}</span>
                  <button type="button" className={css.lockButton} aria-pressed={locked}
                    data-dice-lock={category.id} onClick={() => { toggleLock(category.id) }}>
                    {locked ? <Lock size={12} aria-hidden="true" /> : <LockOpen size={12} aria-hidden="true" />}
                    {tt('promptDice.lock')}
                  </button>
                </div>
                <p className={css.categoryValue}>{roll[category.id]}</p>
              </li>
            )
          })}
        </ul>
        <div className={css.result}>
          <span className={css.resultLabel}>{tt('promptDice.result')}</span>
          <p className={css.resultText}>{text}</p>
        </div>
        <footer className={css.footer}>
          <button type="button" className={css.secondary} onClick={reroll}>{tt('promptDice.roll')}</button>
          {prompt.trim() !== '' ? <button type="button" className={css.secondary} onClick={() => { onApply(text, 'replace'); onClose() }}>{tt('promptDice.replace')}</button> : null}
          <button type="submit" className={css.primary}>{tt('promptDice.insert')}</button>
        </footer>
      </form>
    </dialog>,
    document.body,
  )
}
