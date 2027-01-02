import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'
import { isImageInspectMode, inspectSystemPrompt, inspectUserPrompt, parseInspectAnswer } from '../src/image-inspector.ts'
import { INSPECT_API } from '../src/protocol.ts'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-inspect-'))
process.env.DSH_HOME = root
const { makeRoutes } = await import('../lib/index.js')

after(async () => { await fs.rm(root, { recursive: true, force: true }) })

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function invoke(route, body) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    headers: { host: 'localhost:3000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    method: 'POST',
    url: route.path,
  })
  let status
  let content
  return route.handler(request, { writeHead(value) { status = value }, end(value) { content = value } })
    .then(() => ({ status, body: JSON.parse(content) }))
}

test('parseInspectAnswer reads strict JSON, fenced JSON and falls back to OCR text', () => {
  const strict = parseInspectAnswer('{"quality": 86, "verdict": "pass", "issues": [], "ocrText": "OPEN", "summary": "good"}')
  assert.deepEqual(strict, { quality: 86, verdict: 'pass', issues: [], ocrText: 'OPEN', summary: 'good' })

  const fenced = parseInspectAnswer('```json\n{"score": "72/100", "feedback": "small hands", "issues": [{"text": "手指异常", "severity": "high"}, "水印"], "text": "SALE"}\n```')
  assert.equal(fenced.quality, 72)
  assert.equal(fenced.verdict, 'review')
  assert.equal(fenced.summary, 'small hands')
  assert.equal(fenced.ocrText, 'SALE')
  assert.deepEqual(fenced.issues, [{ text: '手指异常', severity: 'high' }, { text: '水印' }])

  const fallback = parseInspectAnswer('  纯文本 OCR 结果  ')
  assert.deepEqual(fallback, { quality: null, verdict: 'unknown', issues: [], ocrText: '纯文本 OCR 结果', summary: '' })

  const clamped = parseInspectAnswer('{"quality": 140, "verdict": "nope", "issues": "blurry"}')
  assert.equal(clamped.quality, 100)
  assert.equal(clamped.verdict, 'pass')
  assert.deepEqual(clamped.issues, [{ text: 'blurry' }])
})

test('inspect prompts follow mode and language', () => {
  assert.equal(isImageInspectMode('both'), true)
  assert.equal(isImageInspectMode('score'), false)
  const zh = inspectSystemPrompt('zh-CN', 'both')
  assert.match(zh, /图片检查助手/)
  assert.match(zh, /ocrText/)
  const en = inspectSystemPrompt('en', 'ocr')
  assert.match(en, /Transcribe every clearly readable/)
  assert.doesNotMatch(en, /Score visual quality/)
  assert.match(inspectUserPrompt('zh', 'both', '一只猫'), /生成提示词：一只猫/)
  assert.match(inspectUserPrompt('en', 'quality', ''), /^Check quality and issues\.$/)
})

test('inspect route returns host vision result for a data URL and validates bad input', async () => {
  const calls = []
  const routes = makeRoutes({
    settings: { describe: () => [], mutate: async () => {} },
    resolve: () => ({ apiUrl: '', apiKey: '' }),
    skills: {
      list: async () => ({ skills: [] }),
      run: async () => { throw new Error('unused') },
      task: () => undefined,
      tasksOfCanvas: () => [],
      cancel: async () => false,
      inspectImage: async request => {
        calls.push(request)
        return { quality: 91, verdict: 'pass', issues: [], ocrText: 'OK', summary: 'fine' }
      },
    },
  })
  const route = routes.find(item => item.path === INSPECT_API && item.kind === 'exact')
  assert.ok(route)

  const ok = await invoke(route, { dataUrl: `data:image/png;base64,${PNG}`, prompt: '一只猫', mode: 'both', language: 'en' })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.result.quality, 91)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].fallback, undefined)
  assert.equal(calls[0].mode, 'both')
  assert.equal(calls[0].prompt, '一只猫')
  assert.equal(calls[0].images[0].mime, 'image/png')
  assert.equal(Buffer.isBuffer(calls[0].images[0].data), true)

  const missing = await invoke(route, { prompt: 'x' })
  assert.equal(missing.body.ok, false)
  assert.equal(missing.body.code, 'bad-request')
  assert.equal(calls.length, 1)

  const badMode = await invoke(route, { dataUrl: `data:image/png;base64,${PNG}`, mode: 'score' })
  assert.equal(badMode.body.ok, true)
  assert.equal(calls[1].mode, 'both')

  const routesNoVision = makeRoutes({ settings: { describe: () => [], mutate: async () => {} }, resolve: () => ({ apiUrl: '', apiKey: '' }) })
  const unavailable = await invoke(routesNoVision.find(item => item.path === INSPECT_API && item.kind === 'exact'), { dataUrl: `data:image/png;base64,${PNG}` })
  assert.equal(unavailable.body.ok, false)
  assert.equal(unavailable.body.code, 'inspect-unavailable')
})

test('inspect route can read a gallery entry and reuses its prompt', async () => {
  const calls = []
  const routes = makeRoutes({
    settings: { describe: () => [], mutate: async () => {} },
    resolve: () => ({ apiUrl: '', apiKey: '' }),
    skills: {
      list: async () => ({ skills: [] }),
      run: async () => { throw new Error('unused') },
      task: () => undefined,
      tasksOfCanvas: () => [],
      cancel: async () => false,
      inspectImage: async request => {
        calls.push(request)
        return { quality: 70, verdict: 'review', issues: [{ text: '偏暗', severity: 'low' }], ocrText: '', summary: '' }
      },
    },
  })
  const route = routes.find(item => item.path === INSPECT_API && item.kind === 'exact')
  const organize = routes.find(item => item.path === '/api/dsh-imagegen/gallery/append' && item.kind === 'exact')
  const appended = await invoke(organize, {
    entry: {
      id: 'g1', createdAt: 1, mode: 'text', model: 'm', prompt: '夕阳下的猫', size: '1:1', quality: '', detail: '', n: 1,
      images: [{ b64: PNG, mime: 'image/png' }],
    },
  })
  assert.equal(appended.body.ok, true)
  const id = appended.body.entries[0].id
  const res = await invoke(route, { galleryId: id, mode: 'quality' })
  assert.equal(res.body.ok, true)
  assert.equal(res.body.result.verdict, 'review')
  assert.equal(calls[0].prompt, '夕阳下的猫')
  assert.equal(calls[0].mode, 'quality')
  assert.equal(calls[0].images[0].mime, 'image/png')
})
