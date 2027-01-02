import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import {
  MAX_BATCH_EXPANDED_OUTPUTS,
  batchOutputCount,
  parseBatchRows,
  type BatchRow,
} from './batch-import.ts'
import css from './batch-import-dialog.module.css'

const SAMPLE_CSV = [
  'prompt,size,quality,n,model',
  '清晨薄雾里的小镇，油画风格,16:9,2k,1,',
  '一只橘猫趴在窗台上，水彩插画,1:1,1k,1,',
].join('\n')

export function BatchImportDialog({ open, busy, onClose, onGenerate }: {
  open: boolean
  busy: boolean
  onClose: () => void
  onGenerate: (rows: BatchRow[]) => void
}): React.JSX.Element | null {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const parsed = useMemo(() => parseBatchRows(text), [text])

  useEffect(() => {
    if (!open) return
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function' && !element.open) element.showModal()
    else element.setAttribute('open', '')
    return () => { if (typeof element.close === 'function' && element.open) element.close() }
  }, [open])

  if (!open) return null

  const outputs = batchOutputCount(parsed.rows)
  const tooMany = outputs > MAX_BATCH_EXPANDED_OUTPUTS
  const canGenerate = !busy && parsed.rows.length > 0 && !tooMany

  const loadFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return
    try {
      setText(await file.text())
      setFileName(file.name)
    } catch {
      setFileName('')
    }
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading} data-batch-import-dialog=""
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <form className={css.form} onSubmit={event => { event.preventDefault(); if (canGenerate) onGenerate(parsed.rows) }}>
        <h2 id={heading}>{tt('batch.title')}</h2>
        <p className={css.hint}>{tt('batch.hint', { max: MAX_BATCH_EXPANDED_OUTPUTS })}</p>
        <div className={css.sourceRow}>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
            data-batch-file=""
            onChange={event => { void loadFile(event.target.files?.[0]) }}
          />
          <button type="button" className={css.secondary} data-batch-template="" onClick={() => { setText(SAMPLE_CSV); setFileName('') }}>
            {tt('batch.template')}
          </button>
        </div>
        {fileName !== '' ? <p className={css.fileName}>{fileName}</p> : null}
        <textarea
          className={css.textarea}
          data-batch-text=""
          value={text}
          onChange={event => { setText(event.target.value) }}
          placeholder={tt('batch.placeholder')}
          aria-label={tt('batch.paste')}
          rows={7}
          spellCheck={false}
        />
        <div className={css.summary} role="status">
          <span>{tt('batch.rows', { count: parsed.rows.length })}</span>
          <span data-batch-outputs="">{tt('batch.outputs', { count: outputs })}</span>
          {parsed.truncated ? <span className={css.warn}>{tt('batch.truncated')}</span> : null}
          {tooMany ? <span className={css.warn}>{tt('batch.tooMany', { count: outputs, limit: MAX_BATCH_EXPANDED_OUTPUTS })}</span> : null}
        </div>
        {parsed.errors.length > 0 ? (
          <ul className={css.errors} data-batch-errors="">
            {parsed.errors.slice(0, 8).map((message, index) => <li key={index}>{message}</li>)}
            {parsed.errors.length > 8 ? <li>{tt('batch.moreErrors', { count: parsed.errors.length - 8 })}</li> : null}
          </ul>
        ) : null}
        {parsed.rows.length > 0 ? (
          <div className={css.preview}>
            <table>
              <thead>
                <tr>
                  <th>{tt('batch.colPrompt')}</th>
                  <th>{tt('batch.colSize')}</th>
                  <th>{tt('batch.colQuality')}</th>
                  <th>{tt('batch.colN')}</th>
                </tr>
              </thead>
              <tbody>
                {parsed.rows.slice(0, 6).map(row => (
                  <tr key={row.line}>
                    <td title={row.prompt}>{row.prompt.length > 24 ? `${row.prompt.slice(0, 24)}…` : row.prompt}</td>
                    <td>{row.size}</td>
                    <td>{row.quality === '' ? '—' : row.quality}</td>
                    <td>{row.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {parsed.rows.length > 6 ? <p className={css.more}>{tt('batch.moreRows', { count: parsed.rows.length - 6 })}</p> : null}
          </div>
        ) : null}
        <footer className={css.footer}>
          <button type="button" className={css.secondary} onClick={onClose}>{tt('batch.cancel')}</button>
          <button type="submit" className={css.primary} data-batch-generate="" disabled={!canGenerate}>
            {busy ? tt('batch.busy') : tt('batch.generate', { count: outputs })}
          </button>
        </footer>
      </form>
    </dialog>,
    document.body,
  )
}
