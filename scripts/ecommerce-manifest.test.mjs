import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildEcommerceListingCsv,
  buildEcommerceListingRows,
  buildEcommerceManifest,
  ecommerceComplianceWarnings,
  ecommerceListingCsvFileName,
  parseAspectRatio,
} from '../src/client/ecommerce-manifest.ts'

const draft = {
  projectId: 'p1',
  projectName: '',
  productName: 'Widget Pro',
  platform: 'Amazon',
  language: 'English',
  size: '1:1',
  promptInfo: '',
}

test('builds one listing row per generated image and checks aspect ratio', () => {
  const items = [{
    id: 't1',
    slotKey: 'main',
    label: '主图',
    status: 'completed',
    model: 'gpt-image-2',
    prompt: 'white background',
    images: [{ width: 1024, height: 1024 }, { width: 1200, height: 900 }],
  }]
  const warnings = ecommerceComplianceWarnings(draft, items)
  assert.equal(warnings.length, 1)
  assert.equal(warnings[0].code, 'image-ratio')

  const rows = buildEcommerceListingRows(draft, items, warning => warning.code)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].fileName, 'Widget-Pro-main-1.png')
  assert.equal(rows[1].fileName, 'Widget-Pro-main-2.png')
  assert.deepEqual(rows[1].warnings, ['image-ratio'])
  assert.equal(rows[0].productName, 'Widget Pro')
})

test('flags platform size mismatches and missing product names', () => {
  const xhs = { ...draft, productName: '', platform: '小红书', size: '1:1' }
  const warnings = ecommerceComplianceWarnings(xhs, [])
  assert.deepEqual(warnings.map(warning => warning.code).sort(), ['missing-product', 'no-images', 'platform-size'])
  const platform = warnings.find(warning => warning.code === 'platform-size')
  assert.equal(platform.expected, '3:4')
  assert.equal(platform.actual, '1:1')
})

test('empty sets still produce a warning row', () => {
  const rows = buildEcommerceListingRows(draft, [], warning => warning.code)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].status, 'empty')
  assert.deepEqual(rows[0].warnings, ['no-images'])
})

test('CSV escapes quotes, commas and newlines and starts with UTF-8 BOM', () => {
  const rows = buildEcommerceListingRows(draft, [{
    slotKey: 'main',
    label: '主图',
    status: 'completed',
    model: 'm',
    prompt: 'line1, "quoted"\nline2',
    images: [{ width: 1024, height: 1024 }],
  }], warning => warning.code)
  const csv = buildEcommerceListingCsv(rows)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.ok(csv.includes('"Widget Pro"'))
  assert.ok(csv.includes('"line1, ""quoted""\nline2"'))
  assert.ok(csv.includes('\r\n'))
})

test('manifest includes rows, compliance and raw image metadata', () => {
  const items = [{
    slotKey: 'main',
    label: '主图',
    status: 'completed',
    model: 'm',
    prompt: 'p',
    images: [{ width: 1024, height: 1024 }],
  }]
  const rows = buildEcommerceListingRows(draft, items, warning => warning.code)
  const manifest = buildEcommerceManifest(draft, items, rows, '2026-01-02T00:00:00.000Z')
  assert.equal(manifest.manifestVersion, 2)
  assert.equal(manifest.generatedAt, '2026-01-02T00:00:00.000Z')
  assert.equal(manifest.listing.imageCount, 1)
  assert.equal(manifest.compliance.ok, true)
  assert.equal(manifest.images.length, 1)
})

test('file name and ratio helpers are deterministic', () => {
  assert.equal(parseAspectRatio('4:3'), 4 / 3)
  assert.equal(parseAspectRatio('auto'), undefined)
  assert.equal(ecommerceListingCsvFileName(draft, new Date('2026-01-02T12:00:00.000Z')), 'dsh-listing-Widget-Pro-2026-01-02.csv')
  assert.equal(ecommerceListingCsvFileName({ ...draft, productName: '', projectName: '' }, new Date('2026-01-02T12:00:00.000Z')), 'dsh-listing-set-2026-01-02.csv')
})
