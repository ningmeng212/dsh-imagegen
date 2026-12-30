import test from 'node:test'
import assert from 'node:assert/strict'
import {
  loadComfyWorkflowLibrary,
  removeComfyWorkflowTemplate,
  saveComfyWorkflowLibrary,
  upsertComfyWorkflowTemplate,
  validateComfyWorkflowDraft,
} from '../src/client/comfy-workflow-library.ts'
import { planComfyWorkflowImport } from '../src/client/share-bundle.ts'

const workflow = JSON.stringify({ '1': { class_type: 'SaveImage', inputs: { filename_prefix: 'studio' } } })

function storage() {
  const data = new Map()
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value) },
  }
}

test('validates and normalizes a workflow template', () => {
  const normalized = saveComfyWorkflowLibrary(storage(), [{ id: 'w1', name: ' Hero ', description: ' studio ', workflow }], 10)
  assert.equal(normalized.length, 1)
  assert.equal(normalized[0].name, 'Hero')
  assert.equal(normalized[0].description, 'studio')
  assert.equal(normalized[0].id, 'w1')
  assert.equal(normalized[0].updatedAt, 10)
  assert.equal(validateComfyWorkflowDraft(workflow).ok, true)
  assert.equal(validateComfyWorkflowDraft('{ bad').ok, false)
  assert.equal(validateComfyWorkflowDraft('{}').ok, false)
})

test('loads only valid stored templates and caps the list', () => {
  const store = storage()
  store.setItem('dsh-imagegen.comfy-workflows.v1', JSON.stringify([
    { id: 'w1', name: 'A', workflow, updatedAt: 1 },
    { id: 'w1', name: 'duplicate', workflow, updatedAt: 2 },
    { id: 'w2', name: '', workflow, updatedAt: 3 },
    { id: 'w3', name: 'B', workflow: '[]', updatedAt: 4 },
  ]))
  const loaded = loadComfyWorkflowLibrary(store)
  assert.deepEqual(loaded.map(item => item.id), ['w1'])
  assert.equal(loaded[0].name, 'A')
  const many = Array.from({ length: 35 }, (_, index) => ({ id: `w${index}`, name: `W${index}`, workflow, updatedAt: index + 1 }))
  const saved = saveComfyWorkflowLibrary(store, many)
  assert.equal(saved.length, 30)
  assert.equal(loadComfyWorkflowLibrary(store).length, 30)
  store.setItem('dsh-imagegen.comfy-workflows.v1', 'not-json')
  assert.deepEqual(loadComfyWorkflowLibrary(store), [])
})

test('upsert replaces by id and prepends new templates', () => {
  const initial = [{ id: 'w1', name: 'One', description: '', workflow, updatedAt: 1 }]
  const updated = upsertComfyWorkflowTemplate(initial, { id: 'w1', name: 'One v2', workflow, updatedAt: 2 }, 2)
  assert.equal(updated.length, 1)
  assert.equal(updated[0].name, 'One v2')
  const added = upsertComfyWorkflowTemplate(updated, { name: 'Two', workflow }, 3)
  assert.deepEqual(added.map(item => item.name), ['Two', 'One v2'])
  assert.deepEqual(removeComfyWorkflowTemplate(added, 'w1').map(item => item.name), ['Two'])
})

test('planComfyWorkflowImport handles overwrite and skip modes', () => {
  const existing = [{ id: 'w1', name: 'One', description: '', workflow, updatedAt: 1 }]
  const incoming = [
    { id: 'w1', name: 'One v2', workflow, updatedAt: 2 },
    { id: 'w2', name: 'Two', workflow, updatedAt: 3 },
  ]
  const skip = planComfyWorkflowImport(existing, incoming, 'skip', 30, 10)
  assert.equal(skip.skipped, 1)
  assert.equal(skip.additions, 1)
  assert.deepEqual(skip.merged.map(item => item.name), ['Two', 'One'])
  const overwrite = planComfyWorkflowImport(existing, incoming, 'overwrite', 30, 10)
  assert.equal(overwrite.updates, 1)
  assert.deepEqual(overwrite.merged.map(item => item.name), ['Two', 'One v2'])
})
