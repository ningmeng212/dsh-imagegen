import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { en, ru, zh } from '../src/client/locales.ts'

const panel = readFileSync(new URL('../src/client/ImageGenPanel.tsx', import.meta.url), 'utf8')
const api = readFileSync(new URL('../src/client/api.ts', import.meta.url), 'utf8')
const usageDialog = readFileSync(new URL('../src/client/UsageCostDialog.tsx', import.meta.url), 'utf8')

test('gallery batch OCR and usage CSV exist in every locale', () => {
  for (const key of ['gallery.ocrSelected', 'gallery.ocrRunning', 'gallery.ocrDone', 'gallery.ocrPartial', 'gallery.ocrFailedWith', 'gallery.ocrHint', 'usage.exportCsv']) {
    assert.equal(typeof zh[key], 'string', key)
    assert.equal(typeof en[key], 'string', key)
    assert.equal(typeof ru[key], 'string', key)
  }
})

test('gallery bulk OCR calls inspect and stores text back to the entry', () => {
  assert.ok(panel.includes('data-gallery-ocr=""'))
  assert.ok(panel.includes("api.inspectImage({ galleryId: id, mode: 'ocr' })"))
  assert.ok(panel.includes('api.gallerySetOcr(id, result.ocrText)'))
  assert.ok(panel.includes('setGalleryOcrProgress({ done: index + 1, total: ids.length })'))
  assert.ok(api.includes('async gallerySetOcr(id: string, text: string): Promise<HistoryEntry[]>'))
  assert.ok(api.includes('fetch(GALLERY_API.ocr, { method: \'POST\''))
})

test('usage dialog exports CSV through the shared download helper', () => {
  assert.ok(usageDialog.includes('data-usage-export=""'))
  assert.ok(usageDialog.includes('usageCsv(summary.rows, prices, selected, currency)'))
  assert.ok(usageDialog.includes('text/csv;charset=utf-8'))
  assert.ok(usageDialog.includes('dsh-imagegen-usage-'))
})
