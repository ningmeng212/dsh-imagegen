import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import { HELP_TOPICS, searchHelpTopics } from './help-center.ts'
import css from './help-center-dialog.module.css'

/** Searchable offline help. Opens from the command palette and the composer. */
export function HelpCenterDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(HELP_TOPICS[0]?.id ?? '')
  const results = useMemo(() => searchHelpTopics(query, key => tt(key)), [query])
  const selected = results.find(topic => topic.id === selectedId) ?? results[0]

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
      <div className={css.shell}>
        <header className={css.head}>
          <div>
            <h2 id={heading}>{tt('helpCenter.title')}</h2>
            <p className={css.hint}>{tt('helpCenter.hint')}</p>
          </div>
          <button type="button" className={css.close} onClick={onClose} aria-label={tt('helpCenter.close')}>×</button>
        </header>
        <div className={css.searchRow}>
          <input
            className={css.search}
            type="search"
            value={query}
            placeholder={tt('helpCenter.searchPlaceholder')}
            aria-label={tt('helpCenter.searchPlaceholder')}
            onChange={event => { setQuery(event.target.value) }}
          />
          <span className={css.count}>{tt('helpCenter.results', { count: results.length })}</span>
        </div>
        {results.length === 0
          ? <p className={css.empty}>{tt('helpCenter.empty')}</p>
          : (
            <div className={css.body}>
              <nav className={css.topics} aria-label={tt('helpCenter.title')}>
                {results.map(topic => (
                  <button
                    key={topic.id}
                    type="button"
                    className={`${css.topicButton} ${selected?.id === topic.id ? css.topicActive : ''}`}
                    aria-current={selected?.id === topic.id ? 'true' : undefined}
                    onClick={() => { setSelectedId(topic.id) }}
                  >
                    {tt(topic.titleKey)}
                  </button>
                ))}
              </nav>
              {selected === undefined ? null : (
                <article className={css.article}>
                  <h3>{tt(selected.titleKey)}</h3>
                  {tt(selected.bodyKey).split('\n').filter(line => line.trim() !== '').map((line, index) => (
                    <p key={index}>{line}</p>
                  ))}
                </article>
              )}
            </div>
          )}
      </div>
    </dialog>,
    document.body,
  )
}
