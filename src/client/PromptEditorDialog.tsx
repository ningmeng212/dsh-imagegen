/**
 * Full-window prompt editor.
 *
 * The composer's prompt field is ~250–300px wide, so a long prompt is only ever
 * half-visible there (and the native resize handle only makes the box taller,
 * never wider). The corner button on the composer opens this dialog instead:
 * one wide, tall field, the same live character counter, and the same enhance /
 * clear actions — edits stream straight into the studio state, so closing can
 * never lose text.
 *
 * Follows the dialog contract the other studio dialogs use: Escape closes, Tab
 * stays inside, focus returns to whatever opened it, and a backdrop click closes.
 */

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { History, Maximize2, Star, X } from 'lucide-react'
import { tt, errorMessage } from './helpers.ts'
import { ImageGenApi } from './api.ts'
import type { PromptVersion } from '../protocol.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import css from './panel.module.css'

export function PromptEditorDialog(props: {
  /** The studio's prompt; this dialog never keeps its own copy. */
  value: string
  /** The active model's prompt limit, or null when it documents none. */
  limit: number | null
  /** The value is at or over the model's documented limit. */
  overLimit: boolean
  enhancing: boolean
  onChange: (next: string) => void
  onEnhance: () => void
  onClear: () => void
  close: () => void
}): React.JSX.Element {
  // Re-render on locale change, matching the rest of the panel.
  useImageGenLanguageTick()
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const api = useRef<ImageGenApi | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [versions, setVersions] = useState<PromptVersion[] | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historyBusy, setHistoryBusy] = useState<string | null>(null)
  const apiClient = (): ImageGenApi => { api.current ??= new ImageGenApi(); return api.current }

  useEffect(() => {
    if (!historyOpen || versions !== null) return
    let cancelled = false
    void (async () => {
      try {
        const list = await apiClient().promptVersions()
        if (!cancelled) { setVersions(list); setHistoryError(null) }
      } catch (error) {
        if (!cancelled) { setVersions([]); setHistoryError(errorMessage(error)) }
      }
    })()
    return () => { cancelled = true }
  }, [historyOpen, versions])

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const textarea = field.current
    textarea?.focus()
    // Land the caret at the end: the user opened this to continue a long prompt.
    if (textarea !== null) textarea.setSelectionRange(textarea.value.length, textarea.value.length)
    const onKey = (event: KeyboardEvent): void => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); props.close() }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); props.close() }
      if (event.key === 'Tab') {
        const focusable = Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled)') ?? [])
        const first = focusable[0]
        const last = focusable.at(-1)
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }
    }
    const element = root.current
    element?.addEventListener('keydown', onKey)
    return () => { element?.removeEventListener('keydown', onKey); previous?.focus() }
    // Mount-only: `close` is a fresh arrow function each render, and re-binding
    // would pull focus out of the field the user is typing in.
  }, [])

  const count = props.value.length
  const counter = props.limit === null
    ? tt('prompt.count', { count })
    : tt('prompt.countLimit', { count, limit: props.limit })

  const saveCurrentVersion = async (): Promise<void> => {
    if (props.value.trim() === '') return
    setHistoryBusy('save')
    setHistoryError(null)
    try {
      setVersions(await apiClient().promptVersionAdd({ text: props.value }))
      setHistoryOpen(true)
    } catch (error) {
      setHistoryError(errorMessage(error))
    } finally {
      setHistoryBusy(null)
    }
  }

  const removeVersion = async (id: string): Promise<void> => {
    setHistoryBusy(id)
    setHistoryError(null)
    try {
      setVersions(await apiClient().promptVersionRemove(id))
    } catch (error) {
      setHistoryError(errorMessage(error))
    } finally {
      setHistoryBusy(null)
    }
  }

  const toggleFavorite = async (version: PromptVersion): Promise<void> => {
    setHistoryBusy(version.id)
    setHistoryError(null)
    try {
      setVersions(await apiClient().promptVersionFavorite(version.id, version.favorite !== true))
    } catch (error) {
      setHistoryError(errorMessage(error))
    } finally {
      setHistoryBusy(null)
    }
  }

  const clearVersions = async (): Promise<void> => {
    if (typeof window !== 'undefined' && !window.confirm(tt('prompt.historyClearConfirm'))) return
    setHistoryBusy('clear')
    setHistoryError(null)
    try {
      await apiClient().promptVersionClear()
      setVersions([])
    } catch (error) {
      setHistoryError(errorMessage(error))
    } finally {
      setHistoryBusy(null)
    }
  }

  return createPortal(
    <div
      className={css.promptEditorBackdrop}
      data-prompt-editor=""
      onClick={event => { if (event.target === event.currentTarget) props.close() }}
    >
      <div
        ref={root}
        className={css.promptEditor}
        role="dialog"
        aria-modal="true"
        aria-label={tt('prompt.editor.title')}
        aria-describedby="dsh-imagegen-prompt-editor-hint"
      >
        <header className={css.promptEditorHeader}>
          <span className={css.promptEditorTitle}>
            <Maximize2 size={15} strokeWidth={1.8} aria-hidden="true" />
            {tt('prompt.editor.title')}
          </span>
          <span id="dsh-imagegen-prompt-editor-hint" className={css.promptEditorHint}>{tt('prompt.editor.hint')}</span>
          <button
            type="button"
            className={css.promptEditorHistoryToggle}
            data-prompt-history-toggle=""
            aria-pressed={historyOpen}
            onClick={() => { setHistoryOpen(value => !value) }}
          >
            <History size={14} strokeWidth={1.8} aria-hidden="true" />
            {tt('prompt.history')}{versions === null ? '' : ` ${versions.length}`}
          </button>
          <button type="button" className={css.promptEditorClose} aria-label={tt('preview.close')} title={tt('preview.close')} onClick={props.close}>
            <X size={15} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        <textarea
          ref={field}
          className={css.promptEditorField}
          data-prompt-editor-field=""
          value={props.value}
          placeholder={tt('prompt.placeholder')}
          spellCheck={false}
          onChange={event => { props.onChange(event.target.value) }}
        />

        {historyOpen ? (
          <section className={css.promptHistory} data-prompt-history="" aria-label={tt('prompt.history')}>
            <div className={css.promptHistoryHead}>
              <strong>{tt('prompt.history')}</strong>
              <span className={css.promptHistoryHint}>{tt('prompt.historyHint')}</span>
              <span className={css.promptEditorSpacer} />
              <button
                type="button"
                className={css.promptHistoryAction}
                disabled={props.value.trim() === '' || historyBusy !== null}
                onClick={() => { void saveCurrentVersion() }}
              >
                {historyBusy === 'save' ? tt('prompt.historySaving') : tt('prompt.historySave')}
              </button>
              {versions !== null && versions.length > 0 ? (
                <button
                  type="button"
                  className={css.promptHistoryAction}
                  disabled={historyBusy !== null}
                  onClick={() => { void clearVersions() }}
                >
                  {tt('prompt.historyClear')}
                </button>
              ) : null}
            </div>
            {historyError !== null ? <p className={css.promptHistoryError} role="status">{historyError}</p> : null}
            {versions === null ? (
              <p className={css.promptHistoryEmpty}>{tt('prompt.historyLoading')}</p>
            ) : versions.length === 0 ? (
              <p className={css.promptHistoryEmpty}>{tt('prompt.historyEmpty')}</p>
            ) : (
              <ul className={css.promptHistoryList}>
                {versions.map(version => (
                  <li key={version.id} className={css.promptHistoryItem}>
                    <p className={css.promptHistoryText}>{version.text}</p>
                    <div className={css.promptHistoryMeta}>
                      {version.favorite === true ? <span className={css.promptHistoryPinned}>{tt('prompt.historyPinned')}</span> : null}
                      <span>{new Date(version.lastUsedAt).toLocaleString()}</span>
                      {version.model ? <span>{version.model}</span> : null}
                      {version.uses > 1 ? <span>{tt('prompt.historyUses', { count: version.uses })}</span> : null}
                    </div>
                    <div className={css.promptHistoryActions}>
                      <button
                        type="button"
                        className={css.promptHistoryFavorite}
                        data-prompt-history-favorite={version.favorite === true ? 'active' : undefined}
                        aria-pressed={version.favorite === true}
                        aria-label={tt(version.favorite === true ? 'prompt.historyUnfavorite' : 'prompt.historyFavorite')}
                        title={tt(version.favorite === true ? 'prompt.historyUnfavorite' : 'prompt.historyFavorite')}
                        disabled={historyBusy !== null}
                        onClick={() => { void toggleFavorite(version) }}
                      >
                        <Star size={13} strokeWidth={1.8} fill={version.favorite === true ? 'currentColor' : 'none'} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={css.promptHistoryUse}
                        disabled={historyBusy !== null}
                        onClick={() => { props.onChange(version.text) }}
                      >
                        {tt('prompt.historyUse')}
                      </button>
                      <button
                        type="button"
                        className={css.promptHistoryRemove}
                        disabled={historyBusy !== null}
                        onClick={() => { void removeVersion(version.id) }}
                      >
                        {historyBusy === version.id ? tt('prompt.historyRemoving') : tt('prompt.historyRemove')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <footer className={css.promptEditorFooter}>
          <span
            className={css.promptCount}
            data-over={props.overLimit ? '' : undefined}
            title={props.overLimit ? tt('prompt.overLimit', { limit: props.limit ?? 0 }) : undefined}
          >
            {counter}
          </span>
          <span className={css.promptEditorSpacer} />
          <button type="button" className={css.promptClear} disabled={props.value === '' || props.enhancing} onClick={props.onClear}>
            {tt('prompt.clear')}
          </button>
          <button
            type="button"
            className={css.enhanceButton}
            disabled={props.value.trim() === '' || props.enhancing}
            title={tt('prompt.enhanceHint')}
            onClick={props.onEnhance}
          >
            {props.enhancing ? tt('prompt.enhancing') : tt('prompt.enhance')}
          </button>
          <button type="button" className={css.promptEditorDone} onClick={props.close}>
            {tt('prompt.editor.done')}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
