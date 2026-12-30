/**
 * Curated resource template market.
 *
 * Each pack is a normal share bundle (recipes + brand kit + character cards +
 * ComfyUI workflows), so "one-click apply" reuses the exact import planner, conflict
 * handling, checksum and storage paths used by the export/import panel. The
 * catalog is bundled with the plugin: there is no remote marketplace endpoint
 * and applying a pack never sends prompts or local resources anywhere.
 */
import type { ImageRecipe } from '../protocol.ts'
import { PLUGIN_VERSION } from '../protocol.ts'
import { buildShareBundle, type ShareBundle } from './share-bundle.ts'
import type { BrandKit } from './brand-kit.ts'
import type { CharacterCard } from './character-card.ts'
import type { ComfyWorkflowTemplate } from './comfy-workflow-library.ts'
import { GENERATION_QUALITIES, GENERATION_SIZES } from './generation-settings.ts'
import { COMFYUI_WORKFLOW_PRESETS } from '../comfyui.ts'

export const SHARE_TEMPLATE_CATEGORIES = ['ecommerce', 'social', 'character', 'brand', 'illustration', 'workflow', 'custom'] as const
export type ShareTemplateCategory = typeof SHARE_TEMPLATE_CATEGORIES[number]
export type ShareTemplateFilter = 'all' | ShareTemplateCategory

export interface ShareTemplatePack {
  id: string
  category: ShareTemplateCategory
  /** Translation key for built-in packs; custom packs use literal title/description. */
  titleKey?: string
  descriptionKey?: string
  title?: string
  description?: string
  /** True for user-imported template bundles. */
  custom?: boolean
  /** CSS background used for the card banner; purely presentational. */
  accent: string
  /** Recipe name that is applied to the studio after the pack is imported. */
  primaryRecipeName: string
  bundle: ShareBundle
}

const MARKET_TIMESTAMP = Date.UTC(2026, 11, 30)

function recipe(id: string, name: string, prompt: string, size: string, quality = '2k'): ImageRecipe {
  return {
    id,
    version: 1,
    name,
    prompt,
    mode: 'text',
    model: '',
    channelId: '',
    size,
    quality,
    n: 1,
    detail: '',
    references: [],
    createdAt: MARKET_TIMESTAMP,
    updatedAt: MARKET_TIMESTAMP,
  }
}

function kit(
  id: string,
  name: string,
  style: string,
  tone: string,
  colors: string[],
  fonts: string[],
): BrandKit {
  return { id, name, style, tone, colors, fonts, watermark: '', updatedAt: MARKET_TIMESTAMP }
}

function card(id: string, name: string, description: string, prompt: string): CharacterCard {
  return { id, name, description, prompt, references: [], updatedAt: MARKET_TIMESTAMP }
}

function pack(
  id: string,
  category: ShareTemplateCategory,
  titleKey: string,
  descriptionKey: string,
  accent: string,
  primaryRecipeName: string,
  recipes: ImageRecipe[],
  brandKits: BrandKit[] = [],
  characterCards: CharacterCard[] = [],
  comfyWorkflows: ComfyWorkflowTemplate[] = [],
): ShareTemplatePack {
  return {
    id,
    category,
    titleKey,
    descriptionKey,
    accent,
    primaryRecipeName,
    bundle: buildShareBundle({
      recipes,
      brandKits,
      characterCards,
      comfyWorkflows,
      exportedAt: MARKET_TIMESTAMP,
      pluginVersion: PLUGIN_VERSION,
    }, MARKET_TIMESTAMP),
  }
}

/** Five self-contained starter packs. Keeping deterministic ids lets re-applying
 *  a pack skip resources the user already has instead of creating duplicates. */
export const SHARE_TEMPLATE_PACKS: readonly ShareTemplatePack[] = [
  pack(
    'market-ecommerce-studio',
    'ecommerce',
    'shareMarket.pack.ecommerce.title',
    'shareMarket.pack.ecommerce.desc',
    'linear-gradient(135deg, #f7e7ce 0%, #d9b98c 48%, #7c6a55 100%)',
    'White-Background Hero',
    [
      recipe('market-ecommerce-hero', 'White-Background Hero', 'Professional e-commerce hero photo of a premium product centered on a seamless white background, soft studio lighting, gentle contact shadow, crisp focus, high detail, clean composition, no text, no logo, no watermark', '1:1'),
      recipe('market-ecommerce-lifestyle', 'Lifestyle Scene', 'Lifestyle product photo of a premium product on a natural wooden table beside a ceramic cup and a small plant, warm morning window light, shallow depth of field, relaxed modern interior, editorial composition, no text, no watermark', '4:3'),
      recipe('market-ecommerce-macro', 'Macro Detail', 'Extreme macro detail photo of a premium product showing material texture, stitching and finish, dramatic softbox lighting, dark neutral background, sharp focus, commercial product photography, no text, no watermark', '3:2'),
    ],
    [kit('market-kit-clean-studio', 'Clean Studio', 'white seamless studio, soft shadows, high-key lighting, premium product photography', 'clean, confident, premium', ['#F7F5F0', '#2E2A24', '#C9A227', '#8C8F94'], ['Inter', 'Noto Sans SC'])],
  ),
  pack(
    'market-social-poster',
    'social',
    'shareMarket.pack.social.title',
    'shareMarket.pack.social.desc',
    'linear-gradient(135deg, #ff5a5f 0%, #ffd166 52%, #06d6a0 100%)',
    'Social Cover',
    [
      recipe('market-social-cover', 'Social Cover', 'Modern social media poster background, bold color-block layout, vibrant gradient shapes, generous empty copy space in the upper third, editorial graphic design, high energy, no text, no letters, no watermark', '3:4'),
      recipe('market-social-wide', 'Wide Banner', 'Wide social media banner background, abstract geometric shapes with dynamic diagonal composition, colorful gradient lighting, lots of clean negative space for a headline, modern brand campaign, no text, no letters, no watermark', '16:9'),
      recipe('market-social-square', 'Square Promo', 'Square promotional social post background, playful 3D geometric objects, bright studio lighting, clean composition with central empty space for a product, modern advertising style, no text, no letters, no watermark', '1:1'),
    ],
    [kit('market-kit-social-pop', 'Social Pop', 'vibrant editorial poster, bold typography space, color-block layout', 'energetic, modern, shareable', ['#FF5A5F', '#FFD166', '#06D6A0', '#1B1B3A'], ['Poppins', 'Noto Sans SC'])],
  ),
  pack(
    'market-character-sheet',
    'character',
    'shareMarket.pack.character.title',
    'shareMarket.pack.character.desc',
    'linear-gradient(135deg, #9be7ff 0%, #6c8cff 50%, #2c2f6b 100%)',
    'Three-View Turnaround',
    [
      recipe('market-character-turnaround', 'Three-View Turnaround', 'Character reference turnaround sheet of the same friendly young explorer, front view, side view and back view, neutral gray background, consistent face, hairstyle and outfit, full body, clean line art with soft flat colors, no text, no watermark', '3:2'),
      recipe('market-character-expression', 'Expression Sheet', 'Expression sheet of the same friendly young explorer, nine facial expressions, consistent hairstyle and outfit, clean background, appealing character design, no text, no watermark', '4:3'),
      recipe('market-character-portrait', 'Hero Portrait', 'Hero portrait of the same friendly young explorer, dynamic pose, warm cinematic lighting, detailed eyes, expressive face, fantasy adventure atmosphere, no text, no watermark', '3:4'),
    ],
    [],
    [card('market-card-explorer', 'Character Reference', 'A friendly young explorer with expressive eyes, short wavy hair and practical adventure clothing.', 'A friendly young explorer with expressive eyes, short wavy hair, practical adventure clothing, consistent character design, full color')],
  ),
  pack(
    'market-brand-launch',
    'brand',
    'shareMarket.pack.brand.title',
    'shareMarket.pack.brand.desc',
    'linear-gradient(135deg, #d4af37 0%, #5c5470 50%, #111111 100%)',
    'Launch Key Visual',
    [
      recipe('market-brand-key-visual', 'Launch Key Visual', 'Cinematic key visual for a premium brand launch, dramatic studio lighting, elegant abstract architecture, deep black background with warm gold accents, luxurious editorial composition, generous copy space, no text, no logo, no watermark', '16:9'),
      recipe('market-brand-poster', 'Launch Poster', 'Premium launch poster design, bold geometric composition, high-contrast black and warm ivory palette with gold highlights, sophisticated art direction, large clean area for a headline, no text, no letters, no watermark', '3:4'),
      recipe('market-brand-story', 'Brand Story', 'Editorial brand story image, close-up of refined product materials and craftsmanship in a minimalist studio, warm cinematic light, shallow depth of field, premium lifestyle mood, no text, no watermark', '4:3'),
    ],
    [kit('market-kit-launch-noir', 'Launch Noir', 'minimal luxury launch campaign, cinematic lighting, deep contrast, editorial composition', 'bold, premium, forward-looking', ['#111111', '#F4F1EA', '#D4AF37', '#5C5470'], ['Playfair Display', 'Noto Serif SC'])],
  ),
  pack(
    'market-storybook-illustration',
    'illustration',
    'shareMarket.pack.storybook.title',
    'shareMarket.pack.storybook.desc',
    'linear-gradient(135deg, #f7d6a3 0%, #f2a7a0 46%, #4b3f72 100%)',
    'Storybook Cover',
    [
      recipe('market-storybook-cover', 'Storybook Cover', "Children's storybook cover illustration, a small fox with a red scarf looking at a glowing lantern in a cozy forest, hand-painted gouache texture, warm evening light, whimsical details, plenty of empty space at the top for a title, no text, no letters, no watermark", '1:1'),
      recipe('market-storybook-spread', 'Spread Illustration', "Wide children's storybook spread illustration, a small fox and a friendly owl crossing a wooden bridge over a gentle stream, lush forest, soft morning light, hand-painted gouache texture, gentle and imaginative mood, no text, no letters, no watermark", '16:9'),
      recipe('market-storybook-scene', 'Interior Scene', "Children's storybook interior illustration, a cozy treehouse library with tiny lanterns, open books and a curious rabbit, warm magical light, hand-painted gouache texture, rich details, no text, no watermark", '4:3'),
    ],
    [kit('market-kit-storybook-warmth', 'Storybook Warmth', "hand-painted children's storybook illustration, soft gouache texture, warm light, whimsical details", 'gentle, imaginative, reassuring', ['#F7D6A3', '#8DB596', '#F2A7A0', '#4B3F72'], ['Quicksand', 'Noto Sans SC'])],
  ),
  pack(
    'market-comfyui-workflows',
    'workflow',
    'shareMarket.pack.workflows.title',
    'shareMarket.pack.workflows.desc',
    'linear-gradient(135deg, #d8f3dc 0%, #52b788 48%, #1b4332 100%)',
    '',
    [],
    [],
    [],
    COMFYUI_WORKFLOW_PRESETS.map(preset => ({
      id: `market-workflow-${preset.id}`,
      name: `ComfyUI ${preset.id}`,
      description: preset.id === 'upscale' ? 'Basic upscale workflow (denoise 0.35)' : `Basic ${preset.id} workflow`,
      workflow: preset.template,
      updatedAt: MARKET_TIMESTAMP,
    })),
  ),
]

export function shareTemplatePackTitle(pack: ShareTemplatePack, localize: (key: string) => string = key => key): string {
  return pack.title ?? (pack.titleKey === undefined ? pack.id : localize(pack.titleKey))
}

export function shareTemplatePackDescription(pack: ShareTemplatePack, localize: (key: string) => string = key => key): string {
  return pack.description ?? (pack.descriptionKey === undefined ? '' : localize(pack.descriptionKey))
}

/**
 * Turn an imported share bundle into a one-off custom template pack. A recipe
 * is preferred as the primary recipe; workflow-only bundles are accepted so
 * they can still add ComfyUI workflow templates to the local library.
 */
export function templatePackFromBundle(
  bundle: ShareBundle,
  options: { title?: string; description?: string; accent?: string } = {},
): ShareTemplatePack | undefined {
  const primary = bundle.recipes[0]
  const firstWorkflow = bundle.comfyWorkflows[0]
  if (primary === undefined && firstWorkflow === undefined) return undefined
  const title = options.title?.trim() || primary?.name.trim() || firstWorkflow?.name.trim() || 'Custom template'
  const description = options.description?.trim()
    || primary?.prompt.trim().replace(/\s+/g, ' ').slice(0, 160)
    || firstWorkflow?.description.trim()
    || 'Custom ComfyUI workflow pack'
  return {
    id: `custom-${(bundle.checksum || primary?.id || firstWorkflow?.id || 'bundle').slice(0, 16)}`,
    category: 'custom',
    title,
    description,
    accent: options.accent ?? 'linear-gradient(135deg, #dbeafe 0%, #93c5fd 50%, #1e3a8a 100%)',
    primaryRecipeName: primary?.name ?? '',
    bundle,
    custom: true,
  }
}

/** Pure catalog filter used by the dialog and unit tests. `localize` lets the
 *  search match translated titles/descriptions without coupling this module
 *  to the UI locale state. */
export function filterShareTemplatePacks(
  packs: readonly ShareTemplatePack[],
  query: string,
  filter: ShareTemplateFilter,
  localize: (key: string) => string = key => key,
): ShareTemplatePack[] {
  const needle = query.trim().toLowerCase()
  return packs.filter(pack => {
    if (filter !== 'all' && pack.category !== filter) return false
    if (needle === '') return true
    const haystack = [
      pack.id,
      pack.category,
      shareTemplatePackTitle(pack, localize),
      shareTemplatePackDescription(pack, localize),
      localize(`shareMarket.category.${pack.category}`),
      ...pack.bundle.recipes.map(item => item.name),
      ...pack.bundle.brandKits.map(item => item.name),
      ...pack.bundle.characterCards.map(item => `${item.name} ${item.description}`),
      ...pack.bundle.comfyWorkflows.map(item => `${item.name} ${item.description}`),
    ].join('\n').toLowerCase()
    return haystack.includes(needle)
  })
}

/** Defensive check used by tests and the catalog itself. */
export function templatePackSummary(pack: ShareTemplatePack): { recipes: number; kits: number; cards: number; workflows: number } {
  return {
    recipes: pack.bundle.recipes.length,
    kits: pack.bundle.brandKits.length,
    cards: pack.bundle.characterCards.length,
    workflows: pack.bundle.comfyWorkflows.length,
  }
}

/** Market packs only use ratios/qualities known to the studio. */
export function isSupportedTemplateRecipe(recipe: ImageRecipe): boolean {
  return (GENERATION_SIZES as readonly string[]).includes(recipe.size)
    && (GENERATION_QUALITIES as readonly string[]).includes(recipe.quality)
}
