import assert from 'node:assert/strict'
import test from 'node:test'
import { DICE_CATEGORIES, DICE_CATEGORY_IDS, dicePrompt, insertDicePrompt, rollDice } from '../src/client/prompt-dice.ts'

test('dice categories cover the six prompt dimensions with distinct options', () => {
  assert.deepEqual(DICE_CATEGORIES.map(category => category.id), [...DICE_CATEGORY_IDS])
  for (const category of DICE_CATEGORIES) {
    assert.ok(category.options.length >= 8, `${category.id} needs enough options`)
    assert.equal(new Set(category.options).size, category.options.length, `${category.id} options must be unique`)
  }
})

test('rollDice is deterministic with a supplied random source and clamps its bounds', () => {
  const roll = rollDice(() => 0)
  for (const category of DICE_CATEGORIES) assert.equal(roll[category.id], category.options[0])
  const upper = rollDice(() => 1)
  for (const category of DICE_CATEGORIES) assert.equal(upper[category.id], category.options[category.options.length - 1])
  const invalid = rollDice(() => Number.NaN)
  for (const category of DICE_CATEGORIES) assert.equal(invalid[category.id], category.options[0])
})

test('locked categories keep their previous value while the rest reroll', () => {
  const previous = rollDice(() => 0)
  const next = rollDice(() => 1, previous, { style: true, camera: true })
  assert.equal(next.style, previous.style)
  assert.equal(next.camera, previous.camera)
  assert.notEqual(next.subject, previous.subject)
  assert.notEqual(next.palette, previous.palette)
})

test('dicePrompt joins all fragments and insertDicePrompt appends safely', () => {
  const roll = rollDice(() => 0)
  const text = dicePrompt(roll)
  assert.equal(text, DICE_CATEGORY_IDS.map(id => roll[id]).join('，'))
  assert.equal(insertDicePrompt('', text), text)
  assert.equal(insertDicePrompt('雨中的窗台', text), `雨中的窗台，${text}`)
  assert.equal(insertDicePrompt('雨中的窗台，', text), `雨中的窗台，${text}`)
})
