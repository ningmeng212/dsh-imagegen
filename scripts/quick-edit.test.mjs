import test from 'node:test'
import assert from 'node:assert/strict'
import { QUICK_EDIT_DEFAULT, QUICK_FILTERS, isQuickFilterId, quickEditPlan, quickFilter, rotateQuickState } from '../src/client/quick-edit.ts'
import { en, ru, zh } from '../src/client/locales.ts'

test('quick edit filters are unique and cover the preset lineup', () => {
  assert.deepEqual(QUICK_FILTERS.map(filter => filter.id), ['none', 'mono', 'vintage', 'warm', 'cool', 'vivid', 'bright', 'soft', 'pixelate'])
  assert.equal(new Set(QUICK_FILTERS.map(filter => filter.labelKey)).size, QUICK_FILTERS.length)
  assert.equal(isQuickFilterId('mono'), true)
  assert.equal(isQuickFilterId('unknown'), false)
  assert.equal(quickFilter('pixelate')?.css, '')
  assert.equal(quickFilter('nope'), undefined)
})

test('quick edit filters exist in every locale', () => {
  for (const filter of QUICK_FILTERS) {
    assert.equal(typeof zh[filter.labelKey], 'string')
    assert.equal(typeof en[filter.labelKey], 'string')
    assert.equal(typeof ru[filter.labelKey], 'string')
  }
  for (const key of ['quickEdit.action', 'quickEdit.title', 'quickEdit.rotateLeft', 'quickEdit.compare', 'quickEdit.saveGallery']) {
    assert.equal(typeof zh[key], 'string', key)
    assert.equal(typeof en[key], 'string', key)
    assert.equal(typeof ru[key], 'string', key)
  }
})

test('rotation state wraps around on both directions', () => {
  assert.equal(rotateQuickState(QUICK_EDIT_DEFAULT, 'right').rotation, 90)
  assert.equal(rotateQuickState(QUICK_EDIT_DEFAULT, 'left').rotation, 270)
  assert.equal(rotateQuickState({ ...QUICK_EDIT_DEFAULT, rotation: 90 }, 'left').rotation, 0)
  assert.equal(rotateQuickState({ ...QUICK_EDIT_DEFAULT, rotation: 270 }, 'right').rotation, 0)
  assert.equal(rotateQuickState({ ...QUICK_EDIT_DEFAULT, rotation: 180, flipH: true, filter: 'warm' }, 'right').filter, 'warm')
  assert.equal(rotateQuickState({ ...QUICK_EDIT_DEFAULT, rotation: 180, flipH: true, filter: 'warm' }, 'right').flipH, true)
})

test('quarter turns swap output dimensions and keep the rest untouched', () => {
  assert.deepEqual(quickEditPlan(640, 480, { rotation: 0 }), { width: 640, height: 480, rotated: false })
  assert.deepEqual(quickEditPlan(640, 480, { rotation: 90 }), { width: 480, height: 640, rotated: true })
  assert.deepEqual(quickEditPlan(640, 480, { rotation: 180 }), { width: 640, height: 480, rotated: false })
  assert.deepEqual(quickEditPlan(640, 480, { rotation: 270 }), { width: 480, height: 640, rotated: true })
  assert.deepEqual(quickEditPlan(0, -5, { rotation: 0 }), { width: 1, height: 1, rotated: false })
})
