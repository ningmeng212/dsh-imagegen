import test from 'node:test'
import assert from 'node:assert/strict'
import { checkPromptCompliance, COMPLIANCE_CATEGORIES, COMPLIANCE_MAX_FINDINGS } from '../src/client/compliance.ts'

test('clean prompts produce no findings', () => {
  const report = checkPromptCompliance('a quiet lakeside cabin at sunrise, soft light, 35mm photo')
  assert.equal(report.clean, true)
  assert.deepEqual(report.findings, [])
  assert.equal(checkPromptCompliance('   ').clean, true)
})

test('detects Chinese and English advertising claims', () => {
  const report = checkPromptCompliance('国家级品质，100%有效，零风险，number one')
  assert.equal(report.clean, false)
  const terms = report.findings.map(item => item.term)
  for (const term of ['国家级', '100%', '零风险', 'number one']) assert.ok(terms.includes(term), `missing ${term}`)
  assert.ok(report.findings.every(item => item.category === 'advertising'))
})

test('detects trademark, copyright, portrait, privacy and restricted terms', () => {
  const report = checkPromptCompliance('Nike 联名款，动漫角色，明星肖像，身份证号，枪支')
  const categories = new Set(report.findings.map(item => item.category))
  for (const category of ['trademark', 'copyright', 'portrait', 'privacy', 'restricted']) {
    assert.ok(categories.has(category), `missing ${category}`)
  }
  assert.ok(report.findings.some(item => item.term === 'Nike'))
})

test('deduplicates repeated terms regardless of case and normalizes full-width input', () => {
  const report = checkPromptCompliance('Nike nike ＮＩＫＥ')
  assert.equal(report.clean, false)
  assert.equal(report.findings.length, 1)
  assert.equal(report.findings[0]?.category, 'trademark')
})

test('detects phone numbers and emails as privacy hints', () => {
  const report = checkPromptCompliance('联系 13800138000 或 test@example.com')
  assert.equal(report.clean, false)
  assert.ok(report.findings.some(item => item.category === 'privacy' && item.term === '13800138000'))
  assert.ok(report.findings.some(item => item.category === 'privacy' && item.term === 'test@example.com'))
})

test('exposes a stable category list and caps very noisy prompts', () => {
  assert.deepEqual(COMPLIANCE_CATEGORIES, ['trademark', 'copyright', 'portrait', 'advertising', 'privacy', 'restricted'])
  const noisy = Array.from({ length: 40 }, (_, index) => `品牌标识${index}`).join(' ')
  const report = checkPromptCompliance(noisy)
  assert.ok(report.findings.length <= COMPLIANCE_MAX_FINDINGS)
})
