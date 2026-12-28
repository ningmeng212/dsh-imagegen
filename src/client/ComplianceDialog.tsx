import { useEffect, useId, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { tt } from './helpers.ts'
import { checkPromptCompliance, type ComplianceCategory } from './compliance.ts'
import type { ImageGenKey } from './locales.ts'
import css from './compliance-dialog.module.css'

const CATEGORY_COPY: Record<ComplianceCategory, { label: ImageGenKey; hint: ImageGenKey }> = {
  trademark: { label: 'compliance.category.trademark', hint: 'compliance.hint.trademark' },
  copyright: { label: 'compliance.category.copyright', hint: 'compliance.hint.copyright' },
  portrait: { label: 'compliance.category.portrait', hint: 'compliance.hint.portrait' },
  advertising: { label: 'compliance.category.advertising', hint: 'compliance.hint.advertising' },
  privacy: { label: 'compliance.category.privacy', hint: 'compliance.hint.privacy' },
  restricted: { label: 'compliance.category.restricted', hint: 'compliance.hint.restricted' },
}

export function ComplianceDialog({ prompt, onChange, onClose }: {
  prompt: string
  onChange: (next: string) => void
  onClose: () => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const report = useMemo(() => checkPromptCompliance(prompt), [prompt])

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
      <form className={css.form} onSubmit={event => { event.preventDefault(); onClose() }}>
        <h2 id={heading}>{tt('compliance.title')}</h2>
        <p className={css.hint}>{tt('compliance.hint')}</p>
        <label className={css.label}>
          <span>{tt('compliance.prompt')}</span>
          <textarea className={css.input} value={prompt} rows={5} onChange={event => { onChange(event.target.value) }}
            placeholder={tt('prompt.placeholder')} />
        </label>
        {prompt.trim() === ''
          ? <p className={css.empty}>{tt('compliance.empty')}</p>
          : report.clean
            ? <p className={css.passed} role="status">{tt('compliance.passed')}</p>
            : <>
              <p className={css.summary} role="status">{tt('compliance.findings', { count: report.findings.length })}</p>
              <ul className={css.findings}>
                {report.findings.map((finding, index) => (
                  <li key={`${finding.category}-${finding.term}-${index}`} className={css.finding}>
                    <div className={css.findingHead}>
                      <strong>{tt(CATEGORY_COPY[finding.category].label)}</strong>
                      <code>{finding.term}</code>
                    </div>
                    <p>{tt(CATEGORY_COPY[finding.category].hint)}</p>
                  </li>
                ))}
              </ul>
            </>}
        <p className={css.disclaimer}>{tt('compliance.disclaimer')}</p>
        <footer>
          <button type="submit" className={css.primary}>{tt('compliance.close')}</button>
        </footer>
      </form>
    </dialog>,
    document.body,
  )
}
