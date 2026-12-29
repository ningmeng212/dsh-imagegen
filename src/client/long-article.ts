export const MAX_ARTICLE_CHARS = 20000
export const MAX_ARTICLE_SECTIONS = 12
const SECTION_BODY_LIMIT = 1500
const PROMPT_EXCERPT_LIMIT = 600

export interface ArticleSection {
  title: string
  body: string
  prompt: string
}

export interface ArticlePlan {
  title: string
  sections: ArticleSection[]
  truncated: boolean
  originalLength: number
}

function cleanHeading(value: string): string {
  return value.replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim()
}

function sectionPrompt(articleTitle: string, sectionTitle: string, body: string, index: number, total: number): string {
  const excerpt = body.replace(/\s+/g, ' ').trim().slice(0, PROMPT_EXCERPT_LIMIT)
  return `为文章《${articleTitle}》的第 ${index + 1}/${total} 节「${sectionTitle}」创作一张编辑插画。画面内容：${excerpt}。要求：叙事清晰、构图有留白、色彩协调，适合作为文章配图；不要在图内添加文字、标志或水印。`
}

function makeSection(articleTitle: string, title: string, body: string, index: number, total: number): ArticleSection {
  const cleanTitle = cleanHeading(title).slice(0, 80) || `第 ${index + 1} 节`
  const cleanBody = body.trim().slice(0, SECTION_BODY_LIMIT)
  return {
    title: cleanTitle,
    body: cleanBody,
    prompt: sectionPrompt(articleTitle, cleanTitle, cleanBody, index, total),
  }
}

function splitParagraphs(text: string): string[] {
  const chunks: string[] = []
  let current = ''
  for (const paragraph of text.split(/\n\s*\n/).map(item => item.trim()).filter(Boolean)) {
    if (current !== '' && current.length + paragraph.length + 2 > 700) {
      chunks.push(current)
      current = paragraph
    } else {
      current = current === '' ? paragraph : `${current}\n\n${paragraph}`
    }
  }
  if (current !== '') chunks.push(current)
  return chunks
}

/**
 * Turn pasted Markdown/plain text into a bounded set of illustration briefs.
 * A leading H1 becomes the article title; other headings start sections. Text
 * without headings is grouped by paragraphs so any long copy can be illustrated.
 */
export function planArticle(rawText: string): ArticlePlan {
  const originalLength = rawText.length
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  const overLimit = normalized.length > MAX_ARTICLE_CHARS
  const text = overLimit ? normalized.slice(0, MAX_ARTICLE_CHARS).trim() : normalized
  if (text === '') return { title: '', sections: [], truncated: false, originalLength }

  const lines = text.split('\n')
  const headingPattern = /^(#{1,6})\s+(.+?)\s*#*\s*$/
  const firstNonEmptyIndex = lines.findIndex(line => line.trim() !== '')
  const firstHeading = firstNonEmptyIndex >= 0 ? headingPattern.exec(lines[firstNonEmptyIndex] ?? '') : null
  const titleLineIsHeading = firstHeading !== null && firstHeading[1] === '#'
  const fallbackTitle = cleanHeading((lines[firstNonEmptyIndex] ?? '').replace(/^#{1,6}\s+/, '')).slice(0, 80)
  const title = titleLineIsHeading ? cleanHeading(firstHeading[2] ?? '').slice(0, 80) : fallbackTitle
  const articleTitle = title === '' ? '未命名文章' : title

  const rawSections: Array<{ title: string; body: string }> = []
  let intro: string[] = []
  let active: { title: string; body: string[] } | null = null
  const flush = (): void => {
    if (active !== null) {
      rawSections.push({ title: active.title, body: active.body.join('\n').trim() })
      active = null
    }
  }

  lines.forEach((line, index) => {
    const heading = headingPattern.exec(line)
    if (heading !== null) {
      if (index === firstNonEmptyIndex && titleLineIsHeading) return
      if (active === null && intro.join('\n').trim() !== '') {
        rawSections.push({ title: '导语', body: intro.join('\n').trim() })
        intro = []
      }
      flush()
      active = { title: cleanHeading(heading[2] ?? ''), body: [] }
      return
    }
    if (active !== null) active.body.push(line)
    else intro.push(line)
  })
  flush()
  if (intro.join('\n').trim() !== '' && rawSections.length > 0) rawSections.unshift({ title: '导语', body: intro.join('\n').trim() })

  let prepared = rawSections.filter(section => section.body.trim() !== '')
  if (prepared.length === 0) {
    const bodyWithoutTitle = lines.slice(firstNonEmptyIndex + 1).join('\n').trim()
    prepared = splitParagraphs(bodyWithoutTitle === '' ? text : bodyWithoutTitle).map((body, index) => ({ title: `第 ${index + 1} 节`, body }))
  }
  const sectionLimitTrimmed = prepared.length > MAX_ARTICLE_SECTIONS
  const limited = prepared.slice(0, MAX_ARTICLE_SECTIONS)
  const sections = limited.map((section, index) => makeSection(articleTitle, section.title, section.body, index, limited.length))
  return {
    title: articleTitle,
    sections,
    truncated: overLimit || sectionLimitTrimmed,
    originalLength,
  }
}

export function regenerateSectionPrompt(articleTitle: string, section: Pick<ArticleSection, 'title' | 'body'>, index: number, total: number): string {
  return sectionPrompt(articleTitle, section.title, section.body, index, total)
}
