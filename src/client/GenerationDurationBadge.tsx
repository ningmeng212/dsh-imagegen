import { generationDurationLabel, tt } from './helpers.ts'
import css from './panel.module.css'

/** Display metadata only: downloaded/copied image bytes remain the original. */
export function GenerationDurationBadge({ durationMs, cached }: { durationMs?: number, cached?: boolean }): React.JSX.Element | null {
  if (cached === true) {
    return <span className={css.generationCached} data-generation-cached="" title={tt('cache.reusedHint')}>{tt('cache.reused')}</span>
  }
  const label = generationDurationLabel(durationMs)
  return label === undefined ? null : (
    <span className={css.generationDuration} data-generation-duration="" title={label}>{label}</span>
  )
}
