import type { StoryboardStyle } from './storyboard.ts'
import { STORYBOARD_STYLES, normalizeStoryboardStyle } from './storyboard.ts'

export const CHARACTER_SHEET_TEXT_LIMIT = 400
export const CHARACTER_SHEET_MAX_SCENES = 4
export const CHARACTER_SHEET_VIEWS = ['portrait', 'fullBody', 'expressions', 'scene'] as const
export type CharacterSheetView = typeof CHARACTER_SHEET_VIEWS[number]

export interface CharacterProfile {
  name: string
  gender: string
  age: string
  appearance: string
  outfit: string
  personality: string
  world: string
  extras: string
  style: StoryboardStyle
}

export interface CharacterScene {
  id: string
  label: string
  description: string
  prompt: string
}

export interface CharacterSheetPlan {
  bible: string
  views: Record<CharacterSheetView, string>
  scenes: CharacterScene[]
}

export function emptyCharacterProfile(): CharacterProfile {
  return { name: '', gender: '', age: '', appearance: '', outfit: '', personality: '', world: '', extras: '', style: 'cinematic' }
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function normalizeCharacterProfile(input: Partial<CharacterProfile>): CharacterProfile {
  return {
    name: text(input.name, 40),
    gender: text(input.gender, 20),
    age: text(input.age, 20),
    appearance: text(input.appearance, CHARACTER_SHEET_TEXT_LIMIT),
    outfit: text(input.outfit, CHARACTER_SHEET_TEXT_LIMIT),
    personality: text(input.personality, CHARACTER_SHEET_TEXT_LIMIT),
    world: text(input.world, CHARACTER_SHEET_TEXT_LIMIT),
    extras: text(input.extras, CHARACTER_SHEET_TEXT_LIMIT),
    style: normalizeStoryboardStyle(input.style),
  }
}

export function isCharacterProfileReady(profile: CharacterProfile): boolean {
  return profile.name !== '' && profile.appearance !== ''
}

const STYLE_LABELS: Record<StoryboardStyle, string> = {
  cinematic: 'cinematic film look, dramatic lighting, shallow depth of field',
  anime: 'clean anime illustration, cel shading, expressive eyes',
  realistic: 'photorealistic, natural skin texture, realistic lighting',
  watercolor: 'soft watercolor illustration, paper texture, pastel palette',
  ink: 'traditional Chinese ink painting, brush strokes, monochrome with subtle accent color',
}

function styleText(style: StoryboardStyle): string {
  return STYLE_LABELS[normalizeStoryboardStyle(style)]
}

export function buildCharacterBible(input: Partial<CharacterProfile>): string {
  const profile = normalizeCharacterProfile(input)
  const lines: string[] = []
  if (profile.name !== '') lines.push(`Name: ${profile.name}`)
  if (profile.gender !== '') lines.push(`Gender: ${profile.gender}`)
  if (profile.age !== '') lines.push(`Age: ${profile.age}`)
  if (profile.appearance !== '') lines.push(`Appearance: ${profile.appearance}`)
  if (profile.outfit !== '') lines.push(`Outfit: ${profile.outfit}`)
  if (profile.personality !== '') lines.push(`Personality: ${profile.personality}`)
  if (profile.world !== '') lines.push(`World: ${profile.world}`)
  if (profile.extras !== '') lines.push(`Extras: ${profile.extras}`)
  lines.push(`Art style: ${styleText(profile.style)}`)
  return lines.join('\n')
}

function identity(profile: CharacterProfile): string {
  const parts = [profile.name]
  if (profile.gender !== '') parts.push(profile.gender)
  if (profile.age !== '') parts.push(profile.age)
  if (profile.appearance !== '') parts.push(profile.appearance)
  if (profile.outfit !== '') parts.push(profile.outfit)
  return parts.join(', ')
}

function world(profile: CharacterProfile): string {
  const parts: string[] = []
  if (profile.world !== '') parts.push(profile.world)
  if (profile.personality !== '') parts.push(`personality: ${profile.personality}`)
  if (profile.extras !== '') parts.push(profile.extras)
  return parts.join(', ')
}

export function buildCharacterViewPrompt(profileInput: Partial<CharacterProfile>, view: CharacterSheetView, index = 0, total = 1): string {
  const profile = normalizeCharacterProfile(profileInput)
  if (!isCharacterProfileReady(profile)) return ''
  const subject = identity(profile)
  const setting = world(profile)
  const style = styleText(profile.style)
  const consistent = 'keep the same character identity, face, hairstyle and outfit consistent across images'
  switch (view) {
    case 'portrait':
      return `Character portrait, upper body, facing the camera, neutral friendly expression, clean studio background. Subject: ${subject}. ${setting !== '' ? `Context: ${setting}. ` : ''}${consistent}. Art style: ${style}. No text, no watermark.`
    case 'fullBody':
      return `Full-body character turnaround reference, front view, T-pose, neutral light gray background, complete head-to-toe costume details. Subject: ${subject}. ${setting !== '' ? `Context: ${setting}. ` : ''}${consistent}. Art style: ${style}. No text, no watermark.`
    case 'expressions':
      return `Character expression sheet, five head-and-shoulder portraits arranged in a clean grid on a neutral background: neutral, happy, angry, sad, surprised. Same character identity throughout. Subject: ${subject}. ${setting !== '' ? `Context: ${setting}. ` : ''}${consistent}. Art style: ${style}. No text, no watermark.`
    case 'scene': {
      const fallback = profile.world !== '' ? `environment fitting the world: ${profile.world}` : 'environment fitting the character'
      return `Character in a scene, ${fallback}. Character: ${subject}. ${setting !== '' ? `Context: ${setting}. ` : ''}${consistent}. Art style: ${style}. No text, no watermark.`
    }
  }
}

export function buildCharacterSheetPlan(input: Partial<CharacterProfile>): CharacterSheetPlan {
  const profile = normalizeCharacterProfile(input)
  const views: Record<CharacterSheetView, string> = {
    portrait: buildCharacterViewPrompt(profile, 'portrait'),
    fullBody: buildCharacterViewPrompt(profile, 'fullBody'),
    expressions: buildCharacterViewPrompt(profile, 'expressions'),
    scene: buildCharacterViewPrompt(profile, 'scene'),
  }
  const sceneSeed = profile.world !== '' ? profile.world : profile.appearance
  const scenes: CharacterScene[] = [{
    id: 'scene-1',
    label: `${profile.name} scene`,
    description: sceneSeed,
    prompt: buildCharacterViewPrompt(profile, 'scene'),
  }]
  return { bible: buildCharacterBible(profile), views, scenes }
}

export function characterSheetMarkdown(profileInput: Partial<CharacterProfile>): string {
  const profile = normalizeCharacterProfile(profileInput)
  const plan = buildCharacterSheetPlan(profile)
  const lines = [
    `# ${profile.name !== '' ? profile.name : 'Character'} — Character Sheet`,
    '',
    '## Bible',
    '```',
    plan.bible,
    '```',
    '',
    '## Views',
  ]
  for (const view of CHARACTER_SHEET_VIEWS) {
    lines.push(`### ${view}`, '', plan.views[view], '')
  }
  return lines.join('\n')
}

export function characterSheetExportJson(profileInput: Partial<CharacterProfile>): string {
  const profile = normalizeCharacterProfile(profileInput)
  const plan = buildCharacterSheetPlan(profile)
  return JSON.stringify({ profile, plan }, null, 2)
}

export function characterSheetFileBase(name: string): string {
  const safe = name.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '')
  return safe === '' ? 'character' : safe.slice(0, 48)
}

export { STORYBOARD_STYLES }
