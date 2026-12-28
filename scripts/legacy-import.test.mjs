import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  buildLegacyEntry,
  legacyHistoryId,
  legacyImportPreview,
  runLegacyImport,
  scanLegacyGallery,
} from '../src/legacy-import.ts'

const attachment = {
  attachmentId: 'att-1',
  mediaType: 'image/png',
  bytes: 4,
  width: 16,
  height: 16,
}

const record = {
  id: 'old-1',
  createdAt: 1_700_000_000_000,
  prompt: 'a cat',
  provider: 'openai',
  channel: 'main',
  model: 'gpt-image-2',
  aspectRatio: '1:1',
  generationQuality: 'high',
  tags: ['cat', 'cat', ' pet '],
  attachment,
}

const write = async (root, relative, value) => {
  const target = path.join(root, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, typeof value === 'string' ? value : JSON.stringify(value))
}

const makeRoot = async () => fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-legacy-'))

test('scan reads valid gallery mirror records, tombstones and malformed files', async () => {
  const root = await makeRoot()
  try {
    await write(root, 'gallery/a.json', {
      ...record,
      id: 'old-1',
      createdAt: 100,
    })
    await write(root, 'gallery/b.json', {
      ...record,
      id: 'old-deleted',
      createdAt: 200,
    })
    await write(root, 'gallery/bad-json.json', '{not json')
    await write(root, 'gallery/bad-shape.json', { id: 'x' })
    await write(root, 'gallery/note.txt', 'ignored')
    await write(root, 'gallery-tombstones/old-deleted.json', { id: 'old-deleted' })

    const scan = await scanLegacyGallery(root)
    assert.equal(scan.sourceExists, true)
    assert.equal(scan.files, 4)
    assert.equal(scan.records.length, 1)
    assert.equal(scan.records[0].id, 'old-1')
    assert.equal(scan.records[0].tags.length, 2)
    assert.equal(scan.skippedDeleted, 1)
    assert.equal(scan.skippedInvalid, 2)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('scan reports a missing legacy data directory without throwing', async () => {
  const root = await makeRoot()
  try {
    const scan = await scanLegacyGallery(path.join(root, 'missing'))
    assert.equal(scan.sourceExists, false)
    assert.equal(scan.records.length, 0)
    const preview = legacyImportPreview(scan, new Set(), true)
    assert.equal(preview.available, false)
    assert.equal(preview.candidates, 0)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('preview counts importable and already imported records', async () => {
  const root = await makeRoot()
  try {
    await write(root, 'gallery/a.json', record)
    const scan = await scanLegacyGallery(root)
    const first = legacyImportPreview(scan, new Set(), true)
    assert.equal(first.candidates, 1)
    assert.equal(first.importable, 1)
    assert.equal(first.alreadyImported, 0)
    const second = legacyImportPreview(scan, new Set([legacyHistoryId('old-1')]), false)
    assert.equal(second.importable, 0)
    assert.equal(second.alreadyImported, 1)
    assert.equal(second.attachmentsAvailable, false)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('buildLegacyEntry maps the legacy record into the current history shape', () => {
  const entry = buildLegacyEntry(record, 'AAAA')
  assert.equal(entry.id, 'legacy-old-1')
  assert.equal(entry.createdAt, 1_700_000_000_000)
  assert.equal(entry.mode, 'text')
  assert.equal(entry.model, 'gpt-image-2')
  assert.equal(entry.channel, 'main')
  assert.equal(entry.prompt, 'a cat')
  assert.equal(entry.size, '1:1')
  assert.equal(entry.quality, 'high')
  assert.equal(entry.n, 1)
  assert.deepEqual(entry.images, [{
    b64: 'AAAA',
    mime: 'image/png',
    width: 16,
    height: 16,
    model: 'gpt-image-2',
    channel: 'main',
  }])
})

test('runLegacyImport imports in order, skips existing ids and records partial failures', async () => {
  const root = await makeRoot()
  try {
    await write(root, 'gallery/a.json', record)
    await write(root, 'gallery/b.json', { ...record, id: 'old-2', prompt: 'fail-read' })
    await write(root, 'gallery/c.json', { ...record, id: 'old-3', prompt: 'fail-history' })
    const scan = await scanLegacyGallery(root)
    const existingIds = new Set([legacyHistoryId('old-1')])
    const events = []
    const result = await runLegacyImport({
      scan,
      existingIds,
      readImage: async (ref) => {
        if (ref.attachmentId === 'bad-attachment') throw new Error('attachment missing')
        return { data: new Uint8Array([1, 2, 3, 4]) }
      },
      appendGallery: async (entry, placement) => {
        events.push(['gallery', entry.id, placement])
        return { added: true }
      },
      appendHistory: async (entry) => {
        events.push(['history', entry.id])
        if (entry.prompt === 'fail-history') throw new Error('history rejected')
      },
    })
    // old-1 is already imported, so it is never read again.
    assert.equal(result.imported, 1)
    assert.equal(result.failed, 1)
    assert.equal(result.alreadyImported, 1)
    assert.equal(result.addedToGallery, 2)
    assert.ok(result.errors.some(error => error.includes('history rejected')))
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('runLegacyImport aborts only a record whose attachment read fails', async () => {
  const root = await makeRoot()
  try {
    await write(root, 'gallery/a.json', { ...record, id: 'ok' })
    await write(root, 'gallery/b.json', {
      ...record,
      id: 'bad',
      attachment: { ...attachment, attachmentId: 'bad-attachment' },
    })
    const scan = await scanLegacyGallery(root)
    const calls = []
    const result = await runLegacyImport({
      scan,
      existingIds: new Set(),
      readImage: async (ref) => {
        if (ref.attachmentId === 'bad-attachment') throw new Error('attachment missing')
        return { data: new Uint8Array([1]) }
      },
      appendGallery: async (entry) => {
        calls.push(['gallery', entry.id])
        return { added: false }
      },
      appendHistory: async (entry) => {
        calls.push(['history', entry.id])
      },
    })
    assert.equal(result.imported, 1)
    assert.equal(result.failed, 1)
    assert.equal(result.addedToGallery, 0)
    assert.deepEqual(calls, [['gallery', 'legacy-ok'], ['history', 'legacy-ok']])
    assert.equal(result.errors.length, 1)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
