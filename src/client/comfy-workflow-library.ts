/**
 * Browser-local ComfyUI workflow templates. These are the reusable pieces
 * that can be attached to a share bundle or picked in the channel editor;
 * nothing here contacts the host or an upstream provider.
 */
import { COMFYUI_WORKFLOW_LIMITS, validateComfyUiWorkflow, type ComfyUiWorkflowValidation } from '../comfyui.ts'

export interface ComfyWorkflowTemplate {
  id: string
  name: string
  description: string
  workflow: string
  updatedAt: number
}

export interface ComfyWorkflowStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const COMFY_WORKFLOW_STORAGE_KEY = 'dsh-imagegen.comfy-workflows.v1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** Stable enough local id without WebCrypto. */
export function newComfyWorkflowId(now = Date.now()): string {
  return `workflow-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Validate and bound one workflow coming from a form, storage or a bundle. */
export function normalizeComfyWorkflowTemplate(input: unknown, now = Date.now()): ComfyWorkflowTemplate | undefined {
  if (!isRecord(input)) return undefined
  const name = text(input.name, COMFYUI_WORKFLOW_LIMITS.nameChars)
  if (name === '') return undefined
  const workflow = text(input.workflow, COMFYUI_WORKFLOW_LIMITS.workflowChars)
  const checked = validateComfyUiWorkflow(workflow)
  if (!checked.ok) return undefined
  const id = text(input.id, 80)
  const updatedAt = typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) && input.updatedAt > 0
    ? input.updatedAt
    : now
  return {
    id: id === '' ? newComfyWorkflowId(now) : id,
    name,
    description: text(input.description, COMFYUI_WORKFLOW_LIMITS.descriptionChars),
    workflow,
    updatedAt,
  }
}

/** Validate one workflow independently of its label; used by the editor. */
export function validateComfyWorkflowDraft(workflow: string): ComfyUiWorkflowValidation {
  return validateComfyUiWorkflow(workflow)
}

function normalizeList(value: unknown, now: number): ComfyWorkflowTemplate[] {
  if (!Array.isArray(value)) return []
  const result: ComfyWorkflowTemplate[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const template = normalizeComfyWorkflowTemplate(entry, now)
    if (template === undefined || seen.has(template.id)) continue
    seen.add(template.id)
    result.push(template)
    if (result.length >= COMFYUI_WORKFLOW_LIMITS.workflows) break
  }
  return result
}

/** Read templates from a Storage-like object; corrupt data degrades to empty. */
export function loadComfyWorkflowLibrary(storage: ComfyWorkflowStorage, now = Date.now()): ComfyWorkflowTemplate[] {
  try {
    const raw = storage.getItem(COMFY_WORKFLOW_STORAGE_KEY)
    if (raw === null || raw.trim() === '') return []
    return normalizeList(JSON.parse(raw) as unknown, now)
  } catch {
    return []
  }
}

/** Persist templates as a bounded JSON array. Storage errors propagate. */
export function saveComfyWorkflowLibrary(
  storage: ComfyWorkflowStorage,
  templates: ComfyWorkflowTemplate[],
  now = Date.now(),
): ComfyWorkflowTemplate[] {
  const normalized = normalizeList(templates, now)
  storage.setItem(COMFY_WORKFLOW_STORAGE_KEY, JSON.stringify(normalized))
  return normalized
}

/** Replace by id or append; returns the bounded next list. */
export function upsertComfyWorkflowTemplate(
  templates: ComfyWorkflowTemplate[],
  input: unknown,
  now = Date.now(),
): ComfyWorkflowTemplate[] {
  const template = normalizeComfyWorkflowTemplate(input, now)
  if (template === undefined) return templates
  const next = templates.some(item => item.id === template.id)
    ? templates.map(item => item.id === template.id ? template : item)
    : [template, ...templates]
  return next.slice(0, COMFYUI_WORKFLOW_LIMITS.workflows)
}

/** Remove a template by id; returns the remaining list. */
export function removeComfyWorkflowTemplate(templates: ComfyWorkflowTemplate[], id: string): ComfyWorkflowTemplate[] {
  return templates.filter(item => item.id !== id)
}
