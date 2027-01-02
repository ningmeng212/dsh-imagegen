import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test, { after } from 'node:test'
import {
  PRIVACY_CATEGORIES, PRIVACY_MAX_REGIONS, PRIVACY_MIN_REGION,
  parsePrivacyDetectAnswer, privacyDetectSystemPrompt, privacyDetectUserPrompt,
} from '../src/privacy-detect.ts'
import { PRIVACY_DETECT_API } from '../src/protocol.ts'
import { en, ru, zh } from '../src/client/locales.ts'
import { readFileSync } from 'node:fs'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-privacy-'))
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

test('parsePrivacyDetectAnswer reads strict/fenced JSON, box_2d and corner boxes', () => {
  const strict = parsePrivacyDetectAnswer('{"regions":[{"x":0.1,"y":0.2,"width":0.3,"height":0.25,"label":"face","category":"face"}]}')
  assert.equal(strict.regions.length, 1)
  assert.deepEqual(strict.regions[0], { x: 0.1, y: 0.2, width: 0.3, height: 0.25, label: 'face', category: 'face' })

  const fenced = parsePrivacyDetectAnswer('```json\n{"regions":[{"box_2d":[100,200,300,500],"label":"车牌"}]}\n```')
  assert.equal(fenced.regions.length, 1)
  const box = fenced.regions[0]
  assert.ok(Math.abs(box.x - 0.2) < 1e-9)
  assert.ok(Math.abs(box.y - 0.1) < 1e-9)
  assert.ok(Math.abs(box.width - 0.3) < 1e-9)
  assert.ok(Math.abs(box.height - 0.2) < 1e-9)
  assert.equal(box.category, 'license-plate')

  const corners = parsePrivacyDetectAnswer('{"boxes":[{"x0":10,"y0":20,"x1":50,"y1":60,"label":"身份证"}]}')
  assert.equal(corners.regions.length, 1)
  assert.equal(corners.regions[0].category, 'id-card')
  assert.ok(Math.abs(corners.regions[0].x - 0.1) < 1e-9)
  assert.ok(Math.abs(corners.regions[0].width - 0.4) < 1e-9)

  const list = parsePrivacyDetectAnswer('[{"x":0.1,"y":0.1,"w":0.2,"h":0.2,"label":"手机号"}]')
  assert.equal(list.regions.length, 1)
  assert.equal(list.regions[0].category, 'sensitive-text')

  assert.deepEqual(parsePrivacyDetectAnswer('not json at all').regions, [])
  assert.deepEqual(parsePrivacyDetectAnswer('{"regions":[]}').regions, [])
})

test('parsePrivacyDetectAnswer clamps, grows tiny regions, drops invalid and dedupes overlaps', () => {
  const tiny = parsePrivacyDetectAnswer('{"regions":[{"x":0.5,"y":0.5,"width":0.0001,"height":0.0001,"label":"dot"}]}')
  assert.equal(tiny.regions.length, 1)
  assert.ok(tiny.regions[0].width >= PRIVACY_MIN_REGION)
  assert.ok(tiny.regions[0].height >= PRIVACY_MIN_REGION)

  const clamped = parsePrivacyDetectAnswer('{"regions":[{"x":-0.5,"y":-0.5,"width":3,"height":3,"label":"巨大"}]}')
  assert.equal(clamped.regions.length, 1)
  assert.deepEqual({ x: clamped.regions[0].x, y: clamped.regions[0].y }, { x: 0, y: 0 })
  assert.ok(clamped.regions[0].width <= 1 && clamped.regions[0].height <= 1)

  const invalid = parsePrivacyDetectAnswer('{"regions":[{"x":0.2,"y":0.2,"width":0,"height":0.1,"label":"zero"},{"label":"none"},{"x":"abc","y":0,"width":1,"height":1}]}')
  assert.equal(invalid.regions.length, 0)

  const dedupe = parsePrivacyDetectAnswer('{"regions":[{"x":0.1,"y":0.1,"width":0.3,"height":0.3,"label":"a"},{"x":0.11,"y":0.11,"width":0.3,"height":0.3,"label":"b"}]}')
  assert.equal(dedupe.regions.length, 1)

  const many = parsePrivacyDetectAnswer(JSON.stringify({ regions: Array.from({ length: 60 }, (_, index) => ({ x: (index % 10) / 10, y: Math.floor(index / 10) / 10, width: 0.05, height: 0.05, label: `r${index}` })) }))
  assert.ok(many.regions.length <= PRIVACY_MAX_REGIONS)
  assert.ok(PRIVACY_CATEGORIES.includes('face'))
})

test('privacy prompts follow language and hint', () => {
  assert.match(privacyDetectSystemPrompt('zh-CN'), /隐私信息识别助手/)
  assert.match(privacyDetectSystemPrompt('zh-CN'), /regions/)
  assert.match(privacyDetectSystemPrompt('en'), /privacy redaction assistant/)
  assert.match(privacyDetectSystemPrompt('en'), /license plates/)
  assert.equal(privacyDetectUserPrompt('zh', ''), '请检测这张图片中的隐私区域，并用 JSON 返回打码框。')
  assert.match(privacyDetectUserPrompt('zh', '  只关注车牌  '), /额外关注：只关注车牌/)
  assert.match(privacyDetectUserPrompt('en', 'plates'), /Extra focus: plates/)
  assert.equal(privacyDetectUserPrompt('en', '   '), 'Detect privacy regions in this image and return their redaction boxes as JSON.')
})

test('privacy detect route validates input and calls the host vision skill', async () => {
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
      detectPrivacy: async request => {
        calls.push(request)
        return { regions: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.2, label: 'face', category: 'face' }] }
      },
    },
  })
  const route = routes.find(item => item.path === PRIVACY_DETECT_API && item.kind === 'exact')
  assert.ok(route)

  const bad = await invoke(route, { dataUrl: 'nope' })
  assert.equal(bad.status, 200)
  assert.equal(bad.body.ok, false)
  assert.equal(bad.body.code, 'bad-request')

  const ok = await invoke(route, { dataUrl: `data:image/png;base64,${PNG}`, hint: 'plates', language: 'en' })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.result.regions.length, 1)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].images[0].mime, 'image/png')
  assert.equal(calls[0].images[0].data.length, Buffer.from(PNG, 'base64').length)
  assert.equal(calls[0].hint, 'plates')
  assert.equal(calls[0].language, 'en')

  const unavailable = makeRoutes({
    settings: { describe: () => [], mutate: async () => {} },
    resolve: () => ({ apiUrl: '', apiKey: '' }),
  }).find(item => item.path === PRIVACY_DETECT_API && item.kind === 'exact')
  const row = await invoke(unavailable, { dataUrl: `data:image/png;base64,${PNG}` })
  assert.equal(row.body.ok, false)
  assert.equal(row.body.code, 'privacy-unavailable')
})

test('privacy redaction locales and wiring exist', () => {
  for (const key of ['redact.auto', 'redact.autoBusy', 'redact.autoFound', 'redact.autoNone', 'redact.autoFailed']) {
    for (const locale of [zh, en, ru]) assert.equal(typeof locale[key], 'string', key)
  }
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  assert.match(read('src/skill-runner.ts'), /async detectPrivacy\(/)
  assert.match(read('src/client/RedactDialog.tsx'), /detectPrivacy/)
  assert.match(read('src/client/RedactDialog.tsx'), /data-redact-auto/)
  assert.match(read('src/client/ImageGenPanel.tsx'), /<RedactDialog[\s\S]*api=\{api\}/)
  assert.match(read('src/client/RedactDialog.tsx'), /setRects|setRegions/)
})
