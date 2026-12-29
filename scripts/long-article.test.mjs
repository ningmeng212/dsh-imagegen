import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_ARTICLE_CHARS,
  MAX_ARTICLE_SECTIONS,
  planArticle,
  regenerateSectionPrompt,
} from '../src/client/long-article.ts'

test('planArticle returns an empty plan for blank input', () => {
  assert.deepEqual(planArticle('  \n\n '), { title: '', sections: [], truncated: false, originalLength: 5 })
})

test('planArticle extracts an H1 title and markdown sections', () => {
  const plan = planArticle('# 城市散步指南\n\n导语段落。\n\n## 清晨的街道\n第一段正文。\n\n## 夜晚的灯光\n第二段正文。')
  assert.equal(plan.title, '城市散步指南')
  assert.deepEqual(plan.sections.map(section => section.title), ['导语', '清晨的街道', '夜晚的灯光'])
  assert.match(plan.sections[1].prompt, /城市散步指南/)
  assert.match(plan.sections[1].prompt, /清晨的街道/)
  assert.match(plan.sections[1].prompt, /第一段正文/)
  assert.match(plan.sections[1].prompt, /不要在图内添加文字/)
  assert.equal(plan.truncated, false)
})

test('planArticle splits plain text by paragraphs and uses its first line as title', () => {
  const paragraphs = Array.from({ length: 5 }, (_, index) => `第 ${index + 1} 段：` + '内容'.repeat(180)).join('\n\n')
  const plan = planArticle(`我的随笔\n${paragraphs}`)
  assert.equal(plan.title, '我的随笔')
  assert.ok(plan.sections.length >= 2)
  assert.ok(plan.sections.every(section => /^第 \d+ 节$/.test(section.title)))
  assert.ok(plan.sections.every(section => section.body.length <= 1500))
})

test('planArticle truncates long copy and caps the section count', () => {
  const long = 'A'.repeat(MAX_ARTICLE_CHARS + 20)
  const truncated = planArticle(long)
  assert.equal(truncated.truncated, true)
  assert.equal(truncated.originalLength, MAX_ARTICLE_CHARS + 20)

  const many = ['# 长文', ...Array.from({ length: 20 }, (_, index) => `## 小节 ${index + 1}\n正文 ${index + 1}`)].join('\n\n')
  const capped = planArticle(many)
  assert.equal(capped.sections.length, MAX_ARTICLE_SECTIONS)
  assert.equal(capped.truncated, true)
})

test('regenerateSectionPrompt reflects edited section copy', () => {
  const prompt = regenerateSectionPrompt('文章', { title: '副标题', body: '新的正文内容' }, 1, 3)
  assert.match(prompt, /第 2\/3 节/)
  assert.match(prompt, /副标题/)
  assert.match(prompt, /新的正文内容/)
})
