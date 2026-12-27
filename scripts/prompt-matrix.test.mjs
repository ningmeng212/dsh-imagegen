import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildPromptMatrix,
  extractPromptVariables,
  parseVariableValues,
  promptMatrixCount,
} from '../src/client/prompt-matrix.ts'

test('variables are unique, ordered and support Chinese names', () => {
  assert.deepEqual(extractPromptVariables('一只{风格}的{动物}，{风格}拍摄，{动物}看镜头'),
    ['风格', '动物'])
  assert.deepEqual(extractPromptVariables('没有变量，也没有 {带 空格} 或 {a/b}'), [])
})

test('value lists split on commas and newlines and deduplicate', () => {
  assert.deepEqual(parseVariableValues('猫, 狗\n猫， 鸟；鱼、猫'), ['猫', '狗', '鸟', '鱼'])
  assert.deepEqual(parseVariableValues('   '), [])
})

test('matrix count and expansion follow the cartesian product', () => {
  const values = { 风格: ['水彩', '油画'], 动物: ['猫', '狗', '鸟'] }
  assert.equal(promptMatrixCount(values, ['风格', '动物']), 6)
  assert.equal(promptMatrixCount({ 风格: [] }, ['风格']), 0)
  assert.equal(promptMatrixCount({}, []), 1)
  const prompts = buildPromptMatrix('一只{动物}，{风格}风格', values)
  assert.deepEqual(prompts, [
    '一只猫，水彩风格',
    '一只猫，油画风格',
    '一只狗，水彩风格',
    '一只狗，油画风格',
    '一只鸟，水彩风格',
    '一只鸟，油画风格',
  ])
})

test('repeated placeholders share one value and missing lists yield nothing', () => {
  assert.deepEqual(buildPromptMatrix('{a}和{a}，{b}', { a: ['x'], b: ['1', '2'] }), ['x和x，1', 'x和x，2'])
  assert.deepEqual(buildPromptMatrix('{a}', {}), [])
  assert.deepEqual(buildPromptMatrix('plain prompt', {}), ['plain prompt'])
})
