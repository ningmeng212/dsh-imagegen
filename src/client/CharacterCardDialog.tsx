import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import {
  CHARACTER_CARD_LIMITS,
  characterCardSummary,
  loadCharacterCards,
  normalizeCharacterCard,
  saveCharacterCards,
  type CharacterCard,
  type CharacterReference,
} from './character-card.ts'
import css from './character-card-dialog.module.css'

const REFERENCE_MAX_SIDE = 512

function bytesOf(dataUrl: string): number {
  return Math.floor(dataUrl.length * 3 / 4)
}

async function resizeReference(file: File): Promise<CharacterReference> {
  if (!file.type.startsWith('image/')) throw new Error(tt('characterCard.invalidImage'))
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    if (image.naturalWidth === 0 || image.naturalHeight === 0) throw new Error(tt('characterCard.invalidImage'))
    const scale = Math.min(1, REFERENCE_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error(tt('characterCard.invalidImage'))
    context.drawImage(image, 0, 0, width, height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86)
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg'
    return { name, dataUrl, bytes: bytesOf(dataUrl) }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Create, apply and remove browser-local character cards. Applying selects the
 * edit tab and restores the card's references on the caller side; this dialog
 * only owns its form and localStorage list.
 */
export function CharacterCardDialog({ onApply, onClose }: {
  onApply: (card: CharacterCard) => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [cards, setCards] = useState<CharacterCard[]>(() => loadCharacterCards(window.localStorage))
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [prompt, setPrompt] = useState('')
  const [references, setReferences] = useState<CharacterReference[]>([])
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [])

  const persist = (next: CharacterCard[]): void => {
    if (!saveCharacterCards(window.localStorage, next)) {
      setError(tt('characterCard.storageFailed'))
      return
    }
    setCards(next)
  }

  const addFiles = async (files: FileList | null): Promise<void> => {
    if (files === null || files.length === 0) return
    const incoming = Array.from(files)
    const slots = Math.max(0, CHARACTER_CARD_LIMITS.references - references.length)
    if (incoming.length > slots) setError(tt('characterCard.limit', { count: CHARACTER_CARD_LIMITS.references }))
    const chosen = incoming.slice(0, slots)
    if (chosen.length === 0) return
    setReading(true)
    try {
      const loaded: CharacterReference[] = []
      for (const file of chosen) {
        try {
          loaded.push(await resizeReference(file))
        } catch {
          setError(tt('characterCard.invalidImage'))
        }
      }
      if (loaded.length > 0) setReferences(previous => [...previous, ...loaded].slice(0, CHARACTER_CARD_LIMITS.references))
    } finally {
      setReading(false)
    }
  }

  const save = (): void => {
    const card = normalizeCharacterCard({ name, description, prompt, references }, Date.now())
    if (card === undefined) {
      setError(tt('characterCard.nameRequired'))
      return
    }
    setError(null)
    persist([card, ...cards].slice(0, CHARACTER_CARD_LIMITS.cards))
    setName('')
    setDescription('')
    setPrompt('')
    setReferences([])
  }

  const remove = (id: string): void => {
    setError(null)
    persist(cards.filter(card => card.id !== id))
  }

  const apply = (card: CharacterCard): void => {
    onApply(card)
    onClose()
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.form}>
        <h2 id={heading}>{tt('characterCard.title')}</h2>
        <p className={css.hint}>{tt('characterCard.openHint')}</p>
        {error !== null ? <p className={css.error} role="alert">{error}</p> : null}

        <div className={css.create}>
          <label className={css.field}>
            <span>{tt('characterCard.name')}</span>
            <input value={name} maxLength={CHARACTER_CARD_LIMITS.name} placeholder={tt('characterCard.namePlaceholder')} onChange={event => { setName(event.target.value) }} />
          </label>
          <label className={css.field}>
            <span>{tt('characterCard.description')}</span>
            <input value={description} maxLength={CHARACTER_CARD_LIMITS.description} placeholder={tt('characterCard.descriptionPlaceholder')} onChange={event => { setDescription(event.target.value) }} />
          </label>
          <label className={css.field}>
            <span>{tt('characterCard.prompt')}</span>
            <textarea rows={3} value={prompt} maxLength={CHARACTER_CARD_LIMITS.prompt} placeholder={tt('characterCard.promptPlaceholder')} onChange={event => { setPrompt(event.target.value) }} />
          </label>
          <div className={css.field}>
            <span>{tt('characterCard.reference')} <small>({references.length}/{CHARACTER_CARD_LIMITS.references})</small></span>
            <p className={css.hint}>{tt('characterCard.referenceHint')}</p>
            <div className={css.references}>
              {references.map((reference, index) => (
                <div key={reference.dataUrl.slice(-24) + index} className={css.reference}>
                  <img src={reference.dataUrl} alt={reference.name} />
                  <button type="button" aria-label={tt('characterCard.removeReference')} onClick={() => { setReferences(previous => previous.filter((_, item) => item !== index)) }}>×</button>
                </div>
              ))}
              {references.length < CHARACTER_CARD_LIMITS.references && !reading ? (
                <label className={css.addReference}>
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple
                    onChange={(event) => { void addFiles(event.target.files); event.target.value = '' }} />
                  <span>{tt('characterCard.addReference')}</span>
                </label>
              ) : null}
              {reading ? <span className={css.hint}>{tt('characterCard.reading')}</span> : null}
            </div>
          </div>
          <div className={css.actions}>
            <button type="button" className={css.primary} onClick={save}>{tt('characterCard.save')}</button>
          </div>
        </div>

        {cards.length === 0
          ? <p className={css.empty}>{tt('characterCard.empty')}</p>
          : (
            <ul className={css.list}>
              {[...cards].sort((left, right) => right.updatedAt - left.updatedAt).map(card => (
                <li key={card.id} className={css.item}>
                  {card.references[0] === undefined ? null : <img className={css.thumb} src={card.references[0].dataUrl} alt="" />}
                  <div className={css.itemText}>
                    <strong className={css.itemName}>{card.name}</strong>
                    {characterCardSummary(card) === '' ? null : <span className={css.itemSummary}>{characterCardSummary(card)}</span>}
                    <span className={css.itemMeta}>{tt('characterCard.referenceCount', { count: card.references.length })}</span>
                  </div>
                  <div className={css.itemActions}>
                    <button type="button" className={css.apply} onClick={() => { apply(card) }}>{tt('characterCard.apply')}</button>
                    <button type="button" className={css.delete} onClick={() => { remove(card.id) }}>{tt('characterCard.delete')}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}

        <footer>
          <button type="button" onClick={onClose}>{tt('characterCard.close')}</button>
        </footer>
      </div>
    </dialog>,
    document.body,
  )
}
