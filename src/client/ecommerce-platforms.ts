import type { ProductSetDraft } from '../protocol.ts'

/**
 * Ecommerce platform presets. They only set browser-local draft defaults and
 * add a platform-specific visual brief to the prompt; no platform API is
 * called and no listing is uploaded.
 */
export interface EcommercePlatformPreset {
  id: string
  label: string
  size: string
  language: string
  guidance: string
}

export const ECOMMERCE_PLATFORM_PRESETS: readonly EcommercePlatformPreset[] = [
  { id: '通用', label: '通用', size: '1:1', language: '中文', guidance: '' },
  {
    id: '淘宝 / 京东',
    label: '淘宝 / 京东',
    size: '1:1',
    language: '中文',
    guidance: '中国电商主图要求背景干净、主体清晰居中，商品占画面主要面积；避免价格、水印、促销贴片和无关文字。',
  },
  {
    id: 'Amazon',
    label: 'Amazon',
    size: '1:1',
    language: 'English',
    guidance: 'Amazon listing: main image on a pure white background with the product filling most of the frame; no added text, badges, borders or props.',
  },
  {
    id: '小红书',
    label: '小红书',
    size: '3:4',
    language: '中文',
    guidance: '小红书笔记封面：生活方式氛围、真实光影和自然质感，主体明确，画面可留出标题空间，避免促销贴片。',
  },
  {
    id: '抖音电商',
    label: '抖音电商',
    size: '3:4',
    language: '中文',
    guidance: '抖音商品展示：主体突出、卖点清楚、真实使用场景，适配竖屏信息流，避免杂乱背景和夸张贴字。',
  },
  {
    id: 'Shopify',
    label: 'Shopify',
    size: '1:1',
    language: 'English',
    guidance: 'Shopify storefront: clean consistent background, crisp product detail and balanced composition for product grids.',
  },
  {
    id: 'Etsy',
    label: 'Etsy',
    size: '3:4',
    language: 'English',
    guidance: 'Etsy listing: warm natural light, handcrafted lifestyle feel, show scale and material details, avoid heavy text overlays.',
  },
  {
    id: 'eBay',
    label: 'eBay',
    size: '1:1',
    language: 'English',
    guidance: 'eBay listing: accurate color, uncluttered background and clear product shape; avoid decorative borders or added text.',
  },
  {
    id: 'TikTok Shop',
    label: 'TikTok Shop',
    size: '1:1',
    language: 'English',
    guidance: 'TikTok Shop product card: bold clear subject, authentic usage context, high contrast and readable composition for small screens.',
  },
]

export function ecommercePlatformPreset(platform: string): EcommercePlatformPreset | undefined {
  return ECOMMERCE_PLATFORM_PRESETS.find(preset => preset.id === platform)
}

export function ecommercePlatformGuidance(platform: string): string {
  return ecommercePlatformPreset(platform)?.guidance ?? ''
}

/** Select a platform and apply its recommended aspect ratio and copy language. */
export function applyEcommercePlatformPreset(draft: ProductSetDraft, platform: string): ProductSetDraft {
  const preset = ecommercePlatformPreset(platform)
  if (preset === undefined) return { ...draft, platform }
  return { ...draft, platform, size: preset.size, language: preset.language }
}
