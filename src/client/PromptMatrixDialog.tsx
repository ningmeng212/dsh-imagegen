import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles, X } from 'lucide-react'
import { tt } from './helpers.ts'
import {
  buildPromptMatrix,
  extractPromptVariables,
  parseVariableValues,
  promptMatrixCount,
} from './prompt-matrix.ts'
import css from './prompt-matrix-dialog.module.css'

interface PromptMatrixDialogProps {
  open: boolean
  prompt: string
  limit: number
  busy: boolean
  onClose: () => void
  onGenerate: (prompts: string[]) => void
}

export function PromptMatrixDialog(props: PromptMatrixDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const { open, prompt } = props
  const variables = useMemo(() => extractPromptVariables(prompt), [prompt])
  const [inputs, setInputs] = useState<Record<string, string>>({})

  useEffect(() => {
    const element = dialog.current
    if (!open || element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function') element.close() }
  }, [open])

  useEffect(() => {
    if (!open) return
    setInputs(Object.fromEntries(variables.map(name => [name, ''])))
  }, [open, variables])

  if (!open) return null

  const parsed = Object.fromEntries(variables.map(name => [name, parseVariableValues(inputs[name] ?? '')]))
  const count = promptMatrixCount(parsed, variables)
  const prompts = count > 0 && count <= props.limit ? buildPromptMatrix(prompt, parsed) : []
  const tooMany = count > props.limit

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={event => { event.preventDefault(); props.onClose() }}
      onClick={event => { if (event.target === event.currentTarget) props.onClose() }}>
      <div className={css.content}>
        <div className={css.top}>
          <div>
            <h2 id={heading}>{tt('matrix.title')}</h2>
            <p className={css.hint}>{tt('matrix.hint')}</p>
          </div>
          <button type="button" className={css.close} aria-label={tt('preview.close')} onClick={props.onClose}><X size={20} /></button>
        </div>
        {variables.length === 0 ? (
          <p className={css.empty}>{tt('matrix.noVariables')}</p>
        ) : (
          <div className={css.variables}>
            {variables.map(name => (
              <label key={name} className={css.variable}>
                <span className={css.variableName}>{`{${name}}`}</span>
                <textarea rows={2} value={inputs[name] ?? ''}
                  placeholder={tt('matrix.valuesPlaceholder')}
                  onChange={event => { setInputs(previous => ({ ...previous, [name]: event.target.value })) }} />
              </label>
            ))}
          </div>
        )}
        {variables.length > 0 ? (
          <>
            <p className={css.summary} data-matrix-count={count}>
              {tooMany
                ? tt('matrix.tooMany', { count, limit: props.limit })
                : tt('matrix.previewCount', { count })}
            </p>
            {tooMany ? <p className={css.error} role="alert">{tt('matrix.tooManyHint', { limit: props.limit })}</p> : null}
            {prompts.length > 0 ? (
              <ul className={css.preview}>
                {prompts.slice(0, 3).map((item, index) => <li key={`${index}:${item}`}>{item}</li>)}
                {prompts.length > 3 ? <li className={css.more}>{tt('matrix.more', { count: prompts.length - 3 })}</li> : null}
              </ul>
            ) : null}
          </>
        ) : null}
        <div className={css.actions}>
          <button type="button" className={css.secondary} onClick={props.onClose}>{tt('preview.close')}</button>
          <button type="button" className={css.primary} disabled={props.busy || prompts.length === 0}
            onClick={() => { props.onGenerate(prompts) }}>
            <Sparkles size={16} aria-hidden="true" />{props.busy ? tt('export.working') : tt('matrix.generate')}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
