/**
 * Local quick image edits for the studio: rotate, flip and CSS-style filters
 * applied on a 2D canvas without calling an upstream model. Pure helpers
 * (state transitions / output plan) stay module-level so they can be unit
 * tested without a DOM; `applyQuickEdit` runs only in the browser.
 */

import type { ImageGenKey } from './locales.ts'

export type QuickFilterId =
  | 'none'
  | 'mono'
  | 'vintage'
  | 'warm'
  | 'cool'
  | 'vivid'
  | 'bright'
  | 'soft'
  | 'pixelate'

export type QuickRotation = 0 | 90 | 180 | 270

export interface QuickFilter {
  id: QuickFilterId
  labelKey: ImageGenKey
  /** Canvas 2D `filter` string; empty for filters handled separately. */
  css: string
}

export const QUICK_FILTERS: readonly QuickFilter[] = [
  { id: 'none', labelKey: 'quickEdit.filter.none', css: '' },
  { id: 'mono', labelKey: 'quickEdit.filter.mono', css: 'grayscale(1) contrast(1.05)' },
  { id: 'vintage', labelKey: 'quickEdit.filter.vintage', css: 'sepia(0.85) contrast(0.95) brightness(1.05)' },
  { id: 'warm', labelKey: 'quickEdit.filter.warm', css: 'sepia(0.25) saturate(1.25)' },
  { id: 'cool', labelKey: 'quickEdit.filter.cool', css: 'hue-rotate(-12deg) saturate(0.9) brightness(1.03)' },
  { id: 'vivid', labelKey: 'quickEdit.filter.vivid', css: 'saturate(1.6) contrast(1.12)' },
  { id: 'bright', labelKey: 'quickEdit.filter.bright', css: 'brightness(1.25) contrast(1.02)' },
  { id: 'soft', labelKey: 'quickEdit.filter.soft', css: 'blur(2px)' },
  { id: 'pixelate', labelKey: 'quickEdit.filter.pixelate', css: '' },
] as const

export interface QuickEditState {
  rotation: QuickRotation
  flipH: boolean
  flipV: boolean
  filter: QuickFilterId
}

export interface QuickEditTarget {
  dataUrl: string
  label?: string
}

export const QUICK_EDIT_DEFAULT: QuickEditState = { rotation: 0, flipH: false, flipV: false, filter: 'none' }

export interface QuickEditPlan {
  width: number
  height: number
  rotated: boolean
}

export function isQuickFilterId(value: string): value is QuickFilterId {
  return QUICK_FILTERS.some(filter => filter.id === value)
}

export function quickFilter(id: string): QuickFilter | undefined {
  return QUICK_FILTERS.find(filter => filter.id === id)
}

/** Rotate by 90° left or right, keeping the state valid. */
export function rotateQuickState(state: QuickEditState, direction: 'left' | 'right'): QuickEditState {
  const step = direction === 'right' ? 90 : 270
  return { ...state, rotation: ((state.rotation + step) % 360) as QuickRotation }
}

/** Output dimensions after rotation; 90°/270° swap width and height. */
export function quickEditPlan(width: number, height: number, state: Pick<QuickEditState, 'rotation'>): QuickEditPlan {
  const safeWidth = Math.max(1, Math.round(width))
  const safeHeight = Math.max(1, Math.round(height))
  const rotated = state.rotation === 90 || state.rotation === 270
  return rotated ? { width: safeHeight, height: safeWidth, rotated } : { width: safeWidth, height: safeHeight, rotated }
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d')
  if (ctx === null) throw new Error('当前浏览器不支持 canvas 2d')
  return ctx
}

/** Apply rotation, flips and the chosen filter to a decoded source canvas. */
export function applyQuickEdit(source: HTMLCanvasElement, state: QuickEditState): HTMLCanvasElement {
  const plan = quickEditPlan(source.width, source.height, state)
  const rotated = createCanvas(plan.width, plan.height)
  const ctx = context2d(rotated)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.save()
  ctx.translate(rotated.width / 2, rotated.height / 2)
  if (state.rotation !== 0) ctx.rotate(state.rotation * Math.PI / 180)
  if (state.flipH || state.flipV) ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1)
  ctx.drawImage(source, -source.width / 2, -source.height / 2)
  ctx.restore()

  if (state.filter === 'pixelate') {
    const block = Math.max(8, Math.round(Math.min(rotated.width, rotated.height) / 96))
    const small = createCanvas(Math.max(1, Math.ceil(rotated.width / block)), Math.max(1, Math.ceil(rotated.height / block)))
    const smallCtx = context2d(small)
    smallCtx.drawImage(rotated, 0, 0, small.width, small.height)
    const output = createCanvas(rotated.width, rotated.height)
    const outputCtx = context2d(output)
    outputCtx.imageSmoothingEnabled = false
    outputCtx.drawImage(small, 0, 0, output.width, output.height)
    return output
  }

  const filter = quickFilter(state.filter)
  if (filter !== undefined && filter.css !== '') {
    const output = createCanvas(rotated.width, rotated.height)
    const outputCtx = context2d(output)
    outputCtx.filter = filter.css
    outputCtx.drawImage(rotated, 0, 0)
    return output
  }
  return rotated
}
