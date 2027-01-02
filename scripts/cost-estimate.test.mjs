import assert from 'node:assert/strict'
import test from 'node:test'
import {
  costCurrencies, currencySymbol, estimateCost, formatMoney, loadCostCurrency, loadModelPrices,
  localMonthKey, parsePriceInput, saveCostCurrency, saveModelPrices, usageCsv, usageMonthKeys, usageSummary,
} from '../src/client/cost-estimate.ts'

const usage = {
  byChannel: {}, totals: { a: 2, b: 1 },
  imagesByChannel: {}, imageTotals: { a: 5, b: 2 },
  months: {
    '2026-01': { totals: { a: 1 }, images: { a: 3 } },
    '2026-02': { totals: { a: 1, b: 1 }, images: { a: 2, b: 2 } },
  },
}

test('usage summaries select a month or all time and total runs and images', () => {
  assert.equal(localMonthKey(new Date(2026, 0, 15)), '2026-01')
  assert.deepEqual(usageMonthKeys(usage), ['2026-02', '2026-01'])

  const february = usageSummary(usage, '2026-02')
  assert.deepEqual(february.rows, [
    { model: 'a', runs: 1, images: 2 },
    { model: 'b', runs: 1, images: 2 },
  ])
  assert.equal(february.totalRuns, 2)
  assert.equal(february.totalImages, 4)

  const all = usageSummary(usage, 'all')
  assert.deepEqual(all.rows, [
    { model: 'a', runs: 2, images: 5 },
    { model: 'b', runs: 1, images: 2 },
  ])
  assert.equal(all.totalImages, 7)
  assert.deepEqual(usageSummary(usage, '2025-12').rows, [])
})

test('cost estimates multiply images by local unit prices and report unpriced models', () => {
  const rows = [
    { model: 'a', runs: 2, images: 5 },
    { model: 'b', runs: 1, images: 2 },
    { model: 'c', runs: 1, images: 0 },
  ]
  const estimate = estimateCost(rows, { a: 0.25, c: 1 })
  assert.equal(estimate.total, 1.25)
  assert.deepEqual(estimate.costs, { a: 1.25, b: null, c: 0 })
  assert.deepEqual(estimate.unpriced, ['b'])
})

test('usage CSV quotes model names and leaves unpriced costs blank', () => {
  const rows = [
    { model: 'a', runs: 2, images: 5 },
    { model: 'comma,"name"', runs: 1, images: 2 },
    { model: 'c', runs: 1, images: 0 },
  ]
  const csv = usageCsv(rows, { a: 0.25, c: 1 }, '2026-02', 'CNY')
  assert.equal(csv, [
    'period,model,runs,images,unit_price,estimated_cost,currency',
    '2026-02,a,2,5,0.25,1.25,CNY',
    '2026-02,"comma,""name""",1,2,,,CNY',
    '2026-02,c,1,0,1,0.00,CNY',
    '',
  ].join('\r\n'))
  assert.equal(usageCsv([], {}, 'all', 'USD'), 'period,model,runs,images,unit_price,estimated_cost,currency\r\n')
})

test('price inputs and stored settings are validated', () => {
  assert.equal(parsePriceInput(''), undefined)
  assert.equal(parsePriceInput('  '), undefined)
  assert.equal(parsePriceInput('0'), 0)
  assert.equal(parsePriceInput('12.5'), 12.5)
  assert.equal(parsePriceInput('-1'), undefined)
  assert.equal(parsePriceInput('abc'), undefined)
  assert.equal(parsePriceInput('Infinity'), undefined)

  const store = new Map()
  globalThis.localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: key => { store.delete(key) },
  }
  saveModelPrices({ a: 1.5, b: 0, bad: -2 })
  assert.deepEqual(loadModelPrices(), { a: 1.5, b: 0 })
  saveCostCurrency('USD')
  assert.equal(loadCostCurrency(), 'USD')
  assert.deepEqual(costCurrencies(), ['CNY', 'USD', 'EUR'])
  assert.equal(currencySymbol('EUR'), '€')
  assert.equal(formatMoney(1.5, 'USD'), '$1.50')

  store.set('dsh-imagegen.cost-prices-v1', '{broken')
  assert.deepEqual(loadModelPrices(), {})
  store.set('dsh-imagegen.cost-currency-v1', 'GBP')
  assert.equal(loadCostCurrency(), 'CNY')
  delete globalThis.localStorage
})
