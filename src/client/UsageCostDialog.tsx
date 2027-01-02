import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RefreshCw, X } from 'lucide-react'
import type { UsageCounters } from '../protocol.ts'
import type { ImageGenApi } from './api.ts'
import {
  costCurrencies,
  currencySymbol,
  estimateCost,
  formatMoney,
  loadCostCurrency,
  loadModelPrices,
  localMonthKey,
  parsePriceInput,
  saveCostCurrency,
  saveModelPrices,
  usageCsv,
  usageMonthKeys,
  usageSummary,
  type CostCurrency,
  type ModelPrices,
} from './cost-estimate.ts'
import { tt } from './helpers.ts'
import { downloadBlob } from './result-board.ts'
import css from './usage-cost.module.css'

/** Cost/usage dialog: host-recorded runs and images priced with local unit prices. */
export function UsageCostDialog({ api, onClose }: { api: ImageGenApi; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [usage, setUsage] = useState<UsageCounters | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const currentMonth = localMonthKey(new Date())
  const [period, setPeriod] = useState(currentMonth)
  const [prices, setPrices] = useState<ModelPrices>(() => loadModelPrices())
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [currency, setCurrency] = useState<CostCurrency>(() => loadCostCurrency())

  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (typeof element.showModal === 'function') element.showModal()
    else element.setAttribute('open', '')
    return () => {
      if (typeof element.close === 'function') element.close()
    }
  }, [])

  useEffect(() => {
    let alive = true
    setError('')
    void api.usage().then(
      value => { if (alive) setUsage(value) },
      (reason: unknown) => { if (alive) setError(reason instanceof Error ? reason.message : String(reason)) },
    )
    return () => { alive = false }
  }, [api, reload])

  const monthKeys = useMemo(() => usage === null ? [] : usageMonthKeys(usage), [usage])
  const options = useMemo(() => ['all', ...[...new Set([currentMonth, ...monthKeys])].sort().reverse()], [currentMonth, monthKeys])
  const selected = options.includes(period) ? period : currentMonth
  const summary = useMemo(
    () => usage === null ? { rows: [], totalRuns: 0, totalImages: 0 } : usageSummary(usage, selected),
    [usage, selected],
  )
  const estimate = useMemo(() => estimateCost(summary.rows, prices), [summary.rows, prices])

  const changePrice = (model: string, raw: string): void => {
    setDrafts(previous => ({ ...previous, [model]: raw }))
    const value = parsePriceInput(raw)
    if (raw.trim() !== '' && value === undefined) return
    setPrices(previous => {
      const next = { ...previous }
      if (value === undefined) delete next[model]
      else next[model] = value
      saveModelPrices(next)
      return next
    })
  }

  const clearDraft = (model: string): void => {
    setDrafts(previous => {
      if (!(model in previous)) return previous
      const next = { ...previous }
      delete next[model]
      return next
    })
  }

  return createPortal(
    <dialog ref={dialog} className={css.dialog} aria-labelledby={heading}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className={css.content}>
        <div className={css.top}>
          <div>
            <h2 id={heading}>{tt('usage.title')}</h2>
            <p className={css.subtitle}>{tt('usage.hint')}</p>
          </div>
          <button type="button" className={css.close} aria-label={tt('preview.close')} onClick={onClose}><X size={20} /></button>
        </div>

        {usage === null
          ? <div className={css.notice} role={error === '' ? 'status' : 'alert'}>
              {error === ''
                ? tt('usage.loading')
                : <>
                    {tt('usage.failed', { message: error })}
                    <button type="button" className={css.inlineButton} onClick={() => { setReload(value => value + 1) }}>{tt('usage.retry')}</button>
                  </>}
            </div>
          : <>
              <div className={css.controls}>
                <label className={css.control}>
                  <span>{tt('usage.period')}</span>
                  <select value={selected} onChange={event => { setPeriod(event.target.value) }}>
                    {options.map(option => <option key={option} value={option}>{option === 'all' ? tt('usage.allTime') : option}</option>)}
                  </select>
                </label>
                <label className={css.control}>
                  <span>{tt('usage.currency')}</span>
                  <select value={currency} onChange={event => {
                    const next: CostCurrency = event.target.value === 'USD' || event.target.value === 'EUR' ? event.target.value : 'CNY'
                    setCurrency(next)
                    saveCostCurrency(next)
                  }}>
                    {costCurrencies().map(option => <option key={option} value={option}>{currencySymbol(option)} {option}</option>)}
                  </select>
                </label>
                <button type="button" className={css.refresh} onClick={() => { setReload(value => value + 1) }}>
                  <RefreshCw size={15} aria-hidden="true" /> {tt('usage.refresh')}
                </button>
                <button type="button" className={css.refresh} data-usage-export="" disabled={summary.rows.length === 0}
                  onClick={() => {
                    const csv = usageCsv(summary.rows, prices, selected, currency)
                    downloadBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), `dsh-imagegen-usage-${selected}.csv`)
                  }}>
                  {tt('usage.exportCsv')}
                </button>
              </div>

              <div className={css.summary}>
                <div className={css.stat}><span>{tt('usage.runs')}</span><strong>{summary.totalRuns.toLocaleString()}</strong></div>
                <div className={css.stat}><span>{tt('usage.images')}</span><strong>{summary.totalImages.toLocaleString()}</strong></div>
                <div className={css.stat} data-usage-cost=""><span>{tt('usage.estimatedCost')}</span><strong>{formatMoney(estimate.total, currency)}</strong></div>
              </div>

              {estimate.unpriced.length === 0 ? null
                : <p className={css.notice}>{tt('usage.unpriced', { models: estimate.unpriced.join('、') })}</p>}

              <div className={css.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>{tt('usage.model')}</th>
                      <th>{tt('usage.runs')}</th>
                      <th>{tt('usage.images')}</th>
                      <th>{tt('usage.unitPrice')}</th>
                      <th>{tt('usage.cost')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.rows.length === 0
                      ? <tr><td colSpan={5} className={css.empty}>{tt('usage.empty')}</td></tr>
                      : summary.rows.map(row => {
                          const price = prices[row.model]
                          const cost = estimate.costs[row.model]
                          return <tr key={row.model}>
                            <td className={css.modelCell} title={row.model}>{row.model}</td>
                            <td>{row.runs.toLocaleString()}</td>
                            <td>{row.images.toLocaleString()}</td>
                            <td>
                              <input
                                className={css.price}
                                type="text"
                                inputMode="decimal"
                                aria-label={tt('usage.priceFor', { model: row.model })}
                                placeholder="0.00"
                                value={drafts[row.model] ?? (price === undefined ? '' : String(price))}
                                onChange={event => { changePrice(row.model, event.target.value) }}
                                onBlur={() => { clearDraft(row.model) }}
                              />
                            </td>
                            <td>{cost === null || cost === undefined ? '—' : formatMoney(cost, currency)}</td>
                          </tr>
                        })}
                  </tbody>
                </table>
              </div>
              <p className={css.priceNote}>{tt('usage.priceNote')}</p>
            </>}
      </div>
    </dialog>,
    document.body,
  )
}
