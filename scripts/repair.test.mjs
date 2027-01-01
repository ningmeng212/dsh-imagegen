import test from 'node:test'
import assert from 'node:assert/strict'
import { REPAIR_PRESETS, repairPreset } from '../src/client/repair.ts'

test('repair presets are unique and cover the advertised modes', () => {
  assert.deepEqual(REPAIR_PRESETS.map(preset => preset.id), ['inpaint', 'watermark', 'old-photo', 'cleanup', 'enhance', 'colorize'])
  assert.equal(new Set(REPAIR_PRESETS.map(preset => preset.labelKey)).size, REPAIR_PRESETS.length)
  assert.equal(new Set(REPAIR_PRESETS.map(preset => preset.promptKey)).size, REPAIR_PRESETS.length)
})

test('mask presets ask the editor to open while whole-image repair stays one click', () => {
  assert.equal(repairPreset('inpaint')?.mask, true)
  assert.equal(repairPreset('watermark')?.mask, true)
  assert.equal(repairPreset('old-photo')?.mask, false)
  assert.equal(repairPreset('cleanup')?.mask, true)
  assert.equal(repairPreset('enhance')?.mask, false)
  assert.equal(repairPreset('colorize')?.mask, false)
})

test('unknown repair presets are rejected', () => {
  assert.equal(repairPreset('unknown-mode'), undefined)
  assert.equal(repairPreset(''), undefined)
})
