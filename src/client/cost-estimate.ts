import type { UsageCounters } from '../protocol.ts'

/** One model's usage inside the selected period. */
export interface ModelUsageRow {
  model: string
  runs: number
  images: number
}

export interface UsageSummary {
  rows: ModelUsageRow[]
  totalRuns: number
  totalImages: number
}

export type ModelPrices = Record<string, number>
export type CostCurrency = 'CNY' | 'USD' | 'EUR'
export type CostPeriod = 'all' | string

const PRICE_KEY = 'dsh-imagegen.cost-prices-v1'
const CURRENCY_KEY = 'dsh-imagegen.cost-currency-v1'
const CURRENCIES: readonly CostCurrency[] = ['CNY', 'USD', 'EUR']

function browserStorage(): Storage | undefined {
  try {
    return typeof globalThis.localStorage === 'undefined' ? undefined : globalThis.localStorage
  } catch {
    return undefined
  }
}

/** Local calendar month key (YYYY-MM), matching the host's usage buckets. */
export function localMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

/** Months present in the usage counters, newest first. */
export function usageMonthKeys(usage: Pick<UsageCounters, 'months'>): string[] {
  return Object.keys(usage.months).sort().reverse()
}

/** Aggregate runs and generated images per model for a month or all time. */
export function usageSummary(usage: UsageCounters, period: CostPeriod): UsageSummary {
  const runs = period === 'all' ? usage.totals : usage.months[period]?.totals ?? {}
  const images = period === 'all' ? usage.imageTotals : usage.months[period]?.images ?? {}
  const models = new Set([...Object.keys(runs), ...Object.keys(images)])
  const rows = [...models].sort((a, b) => a.localeCompare(b)).map(model => ({
    model,
    runs: runs[model] ?? 0,
    images: images[model] ?? 0,
  }))
  return {
    rows,
    totalRuns: rows.reduce((sum, row) => sum + row.runs, 0),
    totalImages: rows.reduce((sum, row) => sum + row.images, 0),
  }
}

/** Estimate cost from user-entered per-image prices (not provider billing). */
export function estimateCost(rows: readonly ModelUsageRow[], prices: ModelPrices): {
  total: number
  costs: Record<string, number | null>
  unpriced: string[]
} {
  const costs: Record<string, number | null> = {}
  const unpriced: string[] = []
  let total = 0
  for (const row of rows) {
    const price = prices[row.model]
    if (price === undefined || !Number.isFinite(price) || price < 0) {
      costs[row.model] = null
      if (row.images > 0) unpriced.push(row.model)
      continue
    }
    const cost = price * row.images
    costs[row.model] = cost
    total += cost
  }
  return { total, costs, unpriced }
}

/** CSV export of one period's usage rows; unpriced models leave price and cost blank. */
export function usageCsv(
  rows: readonly ModelUsageRow[],
  prices: ModelPrices,
  period: string,
  currency: CostCurrency,
): string {
  const cell = (value: string | number): string => {
    const text = String(value)
    return /[",\r\n]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text
  }
  const lines = ['period,model,runs,images,unit_price,estimated_cost,currency']
  for (const row of rows) {
    const price = prices[row.model]
    const priced = price !== undefined && Number.isFinite(price) && price >= 0
    lines.push([
      cell(period), cell(row.model), cell(row.runs), cell(row.images),
      priced ? cell(price) : '', priced ? cell((price * row.images).toFixed(2)) : '', cell(currency),
    ].join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}

/** Parse a price field; blank clears the price. */
export function parsePriceInput(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (trimmed === '') return undefined
  const value = Number(trimmed)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

export function loadModelPrices(): ModelPrices {
  try {
    const raw = browserStorage()?.getItem(PRICE_KEY)
    if (raw === undefined || raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const prices: ModelPrices = {}
    for (const [model, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (model === '' || typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue
      prices[model] = value
    }
    return prices
  } catch {
    return {}
  }
}

export function saveModelPrices(prices: ModelPrices): void {
  try {
    browserStorage()?.setItem(PRICE_KEY, JSON.stringify(prices))
  } catch { /* storage may be unavailable */ }
}

export function loadCostCurrency(): CostCurrency {
  try {
    const raw = browserStorage()?.getItem(CURRENCY_KEY)
    return raw === 'USD' || raw === 'EUR' || raw === 'CNY' ? raw : 'CNY'
  } catch {
    return 'CNY'
  }
}

export function saveCostCurrency(currency: CostCurrency): void {
  try {
    browserStorage()?.setItem(CURRENCY_KEY, currency)
  } catch { /* storage may be unavailable */ }
}

export function costCurrencies(): readonly CostCurrency[] {
  return CURRENCIES
}

export function currencySymbol(currency: CostCurrency): string {
  return currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '¥'
}

export function formatMoney(amount: number, currency: CostCurrency): string {
  return `${currencySymbol(currency)}${amount.toFixed(2)}`
}
