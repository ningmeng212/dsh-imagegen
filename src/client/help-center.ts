import type { ImageGenKey } from './locales.ts'

export interface HelpTopic {
  id: string
  titleKey: ImageGenKey
  bodyKey: ImageGenKey
  keywords: string[]
}

export const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: 'quick-start',
    titleKey: 'helpCenter.topic.quickStart.title',
    bodyKey: 'helpCenter.topic.quickStart.body',
    keywords: ['start', 'begin', 'generate', 'prompt', 'model', '开始', '快速', '生成', '提示词'],
  },
  {
    id: 'channels',
    titleKey: 'helpCenter.topic.channels.title',
    bodyKey: 'helpCenter.topic.channels.body',
    keywords: ['channel', 'api', 'key', 'provider', 'models', '渠道', '密钥', '模型', '接口'],
  },
  {
    id: 'quality',
    titleKey: 'helpCenter.topic.quality.title',
    bodyKey: 'helpCenter.topic.quality.body',
    keywords: ['quality', 'tier', 'compare', 'sunburst', '质量', '档位', '对比', '清晰度'],
  },
  {
    id: 'editing',
    titleKey: 'helpCenter.topic.editing.title',
    bodyKey: 'helpCenter.topic.editing.body',
    keywords: ['edit', 'reference', 'mask', 'inpaint', '图生图', '参考图', '遮罩', '编辑'],
  },
  {
    id: 'local-tools',
    titleKey: 'helpCenter.topic.localTools.title',
    bodyKey: 'helpCenter.topic.localTools.body',
    keywords: ['outpaint', 'repair', 'background', 'remove', 'redact', '扩图', '修复', '抠图', '打码'],
  },
  {
    id: 'gallery',
    titleKey: 'helpCenter.topic.gallery.title',
    bodyKey: 'helpCenter.topic.gallery.body',
    keywords: ['gallery', 'history', 'trash', 'export', 'recipe', '图库', '历史', '回收站', '配方', '导出'],
  },
  {
    id: 'prompts',
    titleKey: 'helpCenter.topic.prompts.title',
    bodyKey: 'helpCenter.topic.prompts.body',
    keywords: ['prompt', 'template', 'brand', 'kit', 'enhance', 'matrix', '模板', '品牌', '套件', '矩阵'],
  },
  {
    id: 'canvas',
    titleKey: 'helpCenter.topic.canvas.title',
    bodyKey: 'helpCenter.topic.canvas.body',
    keywords: ['canvas', 'skill', 'layer', 'node', '画布', '技能', '图层', '节点'],
  },
  {
    id: 'privacy',
    titleKey: 'helpCenter.topic.privacy.title',
    bodyKey: 'helpCenter.topic.privacy.body',
    keywords: ['privacy', 'local', 'watermark', 'compliance', 'redact', '隐私', '本地', '水印', '合规', '打码'],
  },
  {
    id: 'shortcuts',
    titleKey: 'helpCenter.topic.shortcuts.title',
    bodyKey: 'helpCenter.topic.shortcuts.body',
    keywords: ['shortcut', 'keyboard', 'command', 'palette', '快捷键', '命令面板', '键盘'],
  },
  {
    id: 'troubleshooting',
    titleKey: 'helpCenter.topic.troubleshooting.title',
    bodyKey: 'helpCenter.topic.troubleshooting.body',
    keywords: ['error', 'timeout', 'slow', 'missing', 'update', '故障', '错误', '超时', '慢', '更新'],
  },
]

/** Case-insensitive AND search across localized title/body plus keywords. */
export function searchHelpTopics(
  query: string,
  resolve: (key: ImageGenKey) => string,
  topics: readonly HelpTopic[] = HELP_TOPICS,
): HelpTopic[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return [...topics]
  return topics.filter(topic => {
    const haystack = `${resolve(topic.titleKey)}\n${resolve(topic.bodyKey)}\n${topic.keywords.join(' ')}`.toLowerCase()
    return terms.every(term => haystack.includes(term))
  })
}
