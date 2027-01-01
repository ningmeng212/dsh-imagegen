import type { ImageGenKey } from './locales.ts'

export type RepairPresetId = 'inpaint' | 'watermark' | 'old-photo' | 'cleanup' | 'enhance' | 'colorize'

export interface RepairPreset {
  id: RepairPresetId
  labelKey: ImageGenKey
  descriptionKey: ImageGenKey
  promptKey: ImageGenKey
  /** Whether the preset asks the panel to open the mask editor. */
  mask: boolean
}

/** Presets for image repair. `mask` presets submit the region painted by the user. */
export const REPAIR_PRESETS: readonly RepairPreset[] = [
  {
    id: 'inpaint',
    labelKey: 'repair.preset.inpaint',
    descriptionKey: 'repair.preset.inpaintDesc',
    promptKey: 'repair.prompt.inpaint',
    mask: true,
  },
  {
    id: 'watermark',
    labelKey: 'repair.preset.watermark',
    descriptionKey: 'repair.preset.watermarkDesc',
    promptKey: 'repair.prompt.watermark',
    mask: true,
  },
  {
    id: 'old-photo',
    labelKey: 'repair.preset.oldPhoto',
    descriptionKey: 'repair.preset.oldPhotoDesc',
    promptKey: 'repair.prompt.oldPhoto',
    mask: false,
  },
  {
    id: 'cleanup',
    labelKey: 'repair.preset.cleanup',
    descriptionKey: 'repair.preset.cleanupDesc',
    promptKey: 'repair.prompt.cleanup',
    mask: true,
  },
  {
    id: 'enhance',
    labelKey: 'repair.preset.enhance',
    descriptionKey: 'repair.preset.enhanceDesc',
    promptKey: 'repair.prompt.enhance',
    mask: false,
  },
  {
    id: 'colorize',
    labelKey: 'repair.preset.colorize',
    descriptionKey: 'repair.preset.colorizeDesc',
    promptKey: 'repair.prompt.colorize',
    mask: false,
  },
] as const

export function repairPreset(id: string): RepairPreset | undefined {
  return REPAIR_PRESETS.find(preset => preset.id === id)
}
