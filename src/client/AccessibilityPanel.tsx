import { useState } from 'react'
import { tt } from './helpers.ts'
import { useImageGenLanguageTick } from './use-language.ts'
import {
  applyAccessibilityPreferences,
  DEFAULT_ACCESSIBILITY_PREFERENCES,
  loadAccessibilityPreferences,
  saveAccessibilityPreferences,
  type AccessibilityPreferences,
} from './accessibility.ts'
import css from './storage-usage.module.css'

const OPTIONS: ReadonlyArray<{
  key: keyof AccessibilityPreferences
  label: 'a11y.reducedMotion' | 'a11y.largeText' | 'a11y.highContrast'
  hint: 'a11y.reducedMotionHint' | 'a11y.largeTextHint' | 'a11y.highContrastHint'
}> = [
  { key: 'reducedMotion', label: 'a11y.reducedMotion', hint: 'a11y.reducedMotionHint' },
  { key: 'largeText', label: 'a11y.largeText', hint: 'a11y.largeTextHint' },
  { key: 'highContrast', label: 'a11y.highContrast', hint: 'a11y.highContrastHint' },
]

/**
 * 无障碍与显示偏好：只写入本机 localStorage 并通过 <html> 属性生效，
 * 与账号设置无关，也无需保存配置。变更立即应用。
 */
export function AccessibilityPanel() {
  useImageGenLanguageTick()
  const [preferences, setPreferences] = useState<AccessibilityPreferences>(() => loadAccessibilityPreferences())

  const update = (patch: Partial<AccessibilityPreferences>): void => {
    setPreferences(current => {
      const next: AccessibilityPreferences = { ...current, ...patch }
      saveAccessibilityPreferences(next)
      applyAccessibilityPreferences(next)
      return next
    })
  }

  const reset = (): void => {
    update({ ...DEFAULT_ACCESSIBILITY_PREFERENCES })
  }

  return (
    <div className={css.panel} data-accessibility-panel="">
      <div className={css.head}>
        <div>
          <div className={css.title}>{tt('a11y.title')}</div>
          <p className={css.hint}>{tt('a11y.hint')}</p>
        </div>
        <div className={css.headActions}>
          <button type="button" className={css.button} onClick={reset}>
            {tt('a11y.reset')}
          </button>
        </div>
      </div>
      <div className={css.a11yList}>
        {OPTIONS.map(option => (
          <label key={option.key} className={css.a11yRow}>
            <input
              type="checkbox"
              checked={preferences[option.key]}
              onChange={(event) => {
                const patch: Partial<AccessibilityPreferences> = {}
                patch[option.key] = event.target.checked
                update(patch)
              }}
            />
            <span className={css.a11yText}>
              <span className={css.a11yTitle}>{tt(option.label)}</span>
              <span className={css.a11yHint}>{tt(option.hint)}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  )
}
