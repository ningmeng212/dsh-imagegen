import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { readPngMetadata } from '../src/client/png-metadata.ts'
import { saveImageToAlbum, shareImageWithSystem, DOWNLOAD_NOTICE_EVENT } from '../src/client/result-board.ts'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
const image = { b64: png, mime: 'image/png' }

function withNavigator(value, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true })
  return Promise.resolve().then(run).finally(() => {
    if (previous === undefined) delete globalThis.navigator
    else Object.defineProperty(globalThis, 'navigator', previous)
  })
}

test('saveImageToAlbum posts the PNG with provenance metadata to the album route', async () => {
  const previousFetch = globalThis.fetch
  const previousWindow = globalThis.window
  const notices = []
  globalThis.window = { dispatchEvent(event) { notices.push(event.detail); return true } }
  let captured
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init }
    return new Response(JSON.stringify({ ok: true, path: '/sdcard/Pictures/DSH-Go/img.png', fileName: 'img.png' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    await saveImageToAlbum(image, 'img', { prompt: '专辑测试提示词', model: 'gpt-image-2.6-sunburst' })
    assert.equal(captured.url.startsWith('/api/dsh-imagegen/download/album?name=img.png'), true)
    assert.equal(captured.init.method, 'POST')
    assert.equal(captured.init.headers['content-type'], 'image/png')
    const metadata = readPngMetadata(new Uint8Array(await captured.init.body.arrayBuffer()))
    assert.equal(metadata.prompt, '专辑测试提示词')
    assert.equal(metadata.model, 'gpt-image-2.6-sunburst')
    assert.equal(notices.length, 1)
    assert.equal(notices[0].kind, 'album')
    assert.equal(notices[0].saved, true)
    assert.equal(notices[0].path, '/sdcard/Pictures/DSH-Go/img.png')
  } finally {
    globalThis.fetch = previousFetch
    globalThis.window = previousWindow
  }
})

test('saveImageToAlbum reports a failed album save and falls back to a browser download', async () => {
  const dom = new JSDOM('<!doctype html><body></body>')
  const previousDocument = globalThis.document
  const previousWindow = globalThis.window
  const previousFetch = globalThis.fetch
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const previousCreate = URL.createObjectURL
  const previousRevoke = URL.revokeObjectURL
  const clicked = []
  const notices = []
  const domWindow = new JSDOM('<!doctype html><body></body>').window
  Object.defineProperty(domWindow, 'CustomEvent', { value: CustomEvent })
  Object.defineProperty(domWindow, 'dispatchEvent', {
    value: (event) => { notices.push(event.detail); return true },
  })
  globalThis.document = dom.window.document
  globalThis.window = domWindow
  URL.createObjectURL = () => 'blob:fixture-album'
  URL.revokeObjectURL = () => {}
  dom.window.HTMLAnchorElement.prototype.click = function click() {
    clicked.push({ href: this.href, download: this.download })
  }
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }, configurable: true })
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, message: 'No writable album directory' }), {
    status: 404,
    headers: { 'content-type': 'application/json' },
  })
  try {
    await saveImageToAlbum(image, 'img')
    assert.equal(clicked.length, 1)
    assert.equal(clicked[0].download, 'img.png')
    assert.equal(notices[0].kind, 'album')
    assert.equal(notices[0].saved, false)
    assert.match(notices[0].error, /No writable album directory/)
  } finally {
    globalThis.document = previousDocument
    globalThis.window = previousWindow
    globalThis.fetch = previousFetch
    URL.createObjectURL = previousCreate
    URL.revokeObjectURL = previousRevoke
    if (previousNavigator === undefined) delete globalThis.navigator
    else Object.defineProperty(globalThis, 'navigator', previousNavigator)
    dom.window.close()
  }
})

test('shareImageWithSystem hands a PNG file to navigator.share', async () => {
  const previousFetch = globalThis.fetch
  let shared
  let fetched = false
  globalThis.fetch = async () => { fetched = true; throw new Error('should not fetch') }
  try {
    await withNavigator({
      userAgent: 'Mozilla/5.0 (Linux; Android 15)',
      canShare: () => true,
      share: async payload => { shared = payload },
    }, async () => {
      await shareImageWithSystem(image, 'shared', { prompt: '分享提示词' })
    })
    assert.equal(fetched, false)
    assert.equal(shared.title, 'shared.png')
    assert.equal(shared.files.length, 1)
    assert.equal(shared.files[0].name, 'shared.png')
    assert.equal(shared.files[0].type, 'image/png')
    const metadata = readPngMetadata(new Uint8Array(await shared.files[0].arrayBuffer()))
    assert.equal(metadata.prompt, '分享提示词')
  } finally {
    globalThis.fetch = previousFetch
  }
})

test('shareImageWithSystem falls back to the album when share is unavailable', async () => {
  const previousFetch = globalThis.fetch
  const previousWindow = globalThis.window
  const notices = []
  globalThis.window = { dispatchEvent(event) { notices.push(event.detail); return true } }
  let albumRequested = false
  globalThis.fetch = async url => {
    albumRequested = String(url).includes('/download/album')
    return new Response(JSON.stringify({ ok: true, path: '/sdcard/Pictures/DSH-Go/shared.png', fileName: 'shared.png' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    await withNavigator({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }, async () => {
      await shareImageWithSystem(image, 'shared')
    })
    assert.equal(albumRequested, true)
    assert.equal(notices[0].kind, 'album')
    assert.equal(notices[0].saved, true)
  } finally {
    globalThis.fetch = previousFetch
    globalThis.window = previousWindow
  }
})

test('shareImageWithSystem ignores a cancelled share sheet', async () => {
  const previousFetch = globalThis.fetch
  let fetched = false
  let notified = false
  globalThis.fetch = async () => { fetched = true; throw new Error('should not fetch') }
  const previousWindow = globalThis.window
  globalThis.window = { dispatchEvent() { notified = true; return true } }
  try {
    await withNavigator({
      userAgent: 'Mozilla/5.0 (Linux; Android 15)',
      canShare: () => true,
      share: async () => { throw new DOMException('cancelled', 'AbortError') },
    }, async () => {
      await shareImageWithSystem(image, 'shared')
    })
    assert.equal(fetched, false)
    assert.equal(notified, false)
  } finally {
    globalThis.fetch = previousFetch
    globalThis.window = previousWindow
  }
})
