export type ComplianceCategory = 'trademark' | 'copyright' | 'portrait' | 'advertising' | 'privacy' | 'restricted'

export interface ComplianceFinding {
  category: ComplianceCategory
  term: string
}

export interface ComplianceReport {
  findings: ComplianceFinding[]
  clean: boolean
}

export const COMPLIANCE_CATEGORIES: ComplianceCategory[] = [
  'trademark',
  'copyright',
  'portrait',
  'advertising',
  'privacy',
  'restricted',
]

/** Keep the result readable when someone pastes a whole brief into the composer. */
export const COMPLIANCE_MAX_FINDINGS = 16

/**
 * Local, deterministic keyword review. These rules are deliberately narrow:
 * they point at terms a commercial publishing review usually wants a human to
 * check, and never claim to be a legal assessment.
 */
const RULES: Array<{ category: ComplianceCategory; source: string }> = [
  {
    category: 'trademark',
    source: String.raw`\b(?:nike|adidas|apple|huawei|xiaomi|gucci|chanel|rolex|disney|pixar|marvel|starbucks|coca[- ]?cola|pepsi|mcdonald'?s|louis vuitton|nintendo|pok[eé]mon)\b`,
  },
  { category: 'trademark', source: String.raw`商标|品牌标识|品牌\s*logo|logo\s*设计|联名款|同款正品` },
  {
    category: 'copyright',
    source: String.raw`\b(?:anime character|copyrighted character|mickey mouse|elsa|harry potter|spider[- ]?man|batman|super mario|pikachu)\b`,
  },
  { category: 'copyright', source: String.raw`动漫角色|二次元角色|影视角色|游戏角色|受版权保护|知名\s*IP|版权角色` },
  {
    category: 'portrait',
    source: String.raw`\b(?:celebrity|real person|famous person|public figure|deepfake|likeness)\b`,
  },
  { category: 'portrait', source: String.raw`明星|名人|网红|公众人物|真人肖像|肖像权|真人照片` },
  {
    category: 'advertising',
    source: String.raw`\b(?:number one|world[- ]?class|best ever|guaranteed|cure|no side effects|risk[- ]?free|zero risk)\b`,
  },
  { category: 'advertising', source: String.raw`100%` },
  { category: 'advertising', source: String.raw`国家级|世界级|最高级|最佳|第一品牌|唯一|顶级|极品|绝对化|包治|根治|治愈|无副作用|稳赚|保本|高收益|零风险` },
  {
    category: 'privacy',
    source: String.raw`\b(?:phone number|email address|id card|bank card|home address|passport number)\b`,
  },
  { category: 'privacy', source: String.raw`身份证号?|银行卡号?|手机号码?|家庭住址|护照号|实名信息` },
  { category: 'privacy', source: String.raw`\b1[3-9]\d{9}\b` },
  { category: 'privacy', source: String.raw`\b[\w.+-]+@[\w-]+\.[\w.-]+\b` },
  {
    category: 'restricted',
    source: String.raw`\b(?:weapon|gun|rifle|explosive|drug|narcotic|blood|gore|nsfw|nude|explicit)\b`,
  },
  { category: 'restricted', source: String.raw`武器|枪支|炸药|毒品|血腥|裸露|色情` },
]

/** Scan a prompt for commercial-review keyword warnings. */
export function checkPromptCompliance(input: string): ComplianceReport {
  const text = input.normalize('NFKC')
  if (text.trim() === '') return { findings: [], clean: true }

  const findings: ComplianceFinding[] = []
  const seen = new Set<string>()
  for (const rule of RULES) {
    for (const match of text.matchAll(new RegExp(rule.source, 'giu'))) {
      const term = match[0]?.trim() ?? ''
      if (term === '') continue
      const key = `${rule.category}:${term.toLocaleLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      findings.push({ category: rule.category, term })
      if (findings.length >= COMPLIANCE_MAX_FINDINGS) return { findings, clean: false }
    }
  }
  return { findings, clean: findings.length === 0 }
}
