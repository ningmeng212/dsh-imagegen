import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MAX_BATCH_ROWS,
  batchOutputCount,
  parseBatchRows,
  parseDelimitedRecords,
} from '../src/client/batch-import.ts'

test('csv records honor quotes and embedded newlines', () => {
  const records = parseDelimitedRecords('prompt,size\n"一只, 猫\n在窗台",16:9\n狗,1:1')
  assert.deepEqual(records, [['prompt', 'size'], ['一只, 猫\n在窗台', '16:9'], ['狗', '1:1']])
})

test('header aliases (Chinese/English) map columns; defaults fill missing fields', () => {
  const result = parseBatchRows(
    '\uFEFF提示词\t画幅\t清晰度\t张数\t模型\n清晨小镇\t16x9\t2K\t2\tgpt-image-2\n窗台橘猫\t\t1k\t\t',
  )
  assert.deepEqual(result.errors, [])
  assert.equal(result.rows.length, 2)
  assert.deepEqual(result.rows[0], { prompt: '清晨小镇', size: '16:9', quality: '2k', n: 2, model: 'gpt-image-2', line: 2 })
  assert.deepEqual(result.rows[1], { prompt: '窗台橘猫', size: 'auto', quality: '1k', n: 1, model: '', line: 3 })
})

test('headerless single-column text becomes one row per line', () => {
  const result = parseBatchRows('一只猫\n\n一只狗\n  \n海边日落')
  assert.equal(result.rows.length, 3)
  assert.equal(result.rows[2].prompt, '海边日落')
  assert.ok(result.rows.every(row => row.size === 'auto' && row.n === 1))
})

test('invalid rows are reported without dropping valid rows', () => {
  const result = parseBatchRows('prompt,n,size\nok,1,1:1\nbad count,9,1:1\nbad size,1,wide\nforbidden,2,4:3')
  assert.equal(result.rows.length, 2)
  assert.equal(result.rows[1].prompt, 'forbidden')
  assert.equal(result.errors.length, 2)
  assert.match(result.errors[0], /数量/)
  assert.match(result.errors[1], /画幅/)
})

test('parser truncates at MAX_BATCH_ROWS and flags it', () => {
  const text = Array.from({ length: MAX_BATCH_ROWS + 5 }, (_, index) => `p${index}`).join('\n')
  const result = parseBatchRows(text)
  assert.equal(result.rows.length, MAX_BATCH_ROWS)
  assert.equal(result.truncated, true)
})

test('output count multiplies row count by model choices', () => {
  const result = parseBatchRows('prompt,n\na,2\nb,1')
  assert.equal(batchOutputCount(result.rows), 3)
  assert.equal(batchOutputCount(result.rows, 2), 6)
})
