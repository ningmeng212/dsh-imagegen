import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { albumSaveDirectory, downloadSaveDirectory, safeDownloadName, saveDownloadBuffer } from '../src/download-save.ts'
import { openFolderInFileManager } from '../src/open-folder.ts'

test('download names keep only a safe basename', () => {
  assert.equal(safeDownloadName('../../报告 1.png'), '报告 1.png')
  assert.equal(safeDownloadName('..\\..\\evil?.png'), 'evil_.png')
  assert.equal(safeDownloadName('   '), 'dsh-image')
  assert.equal(safeDownloadName('.hidden.png'), 'hidden.png')
  assert.ok(safeDownloadName(`${'a'.repeat(300)}.png`).length <= 180)
})

test('saveDownloadBuffer writes unique files and preserves bytes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-downloads-'))
  try {
    const first = await saveDownloadBuffer(new Uint8Array([1, 2, 3]), '../report.png', root)
    const second = await saveDownloadBuffer(new Uint8Array([4, 5]), '../report.png', root)
    assert.equal(first.fileName, 'report.png')
    assert.equal(second.fileName, 'report-2.png')
    assert.deepEqual([...await fs.readFile(first.path)], [1, 2, 3])
    assert.deepEqual([...await fs.readFile(second.path)], [4, 5])
    assert.equal(path.dirname(first.path), root)
    assert.equal(path.dirname(second.path), root)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('downloadSaveDirectory honors the host override', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-download-dir-'))
  const previous = process.env.DSH_IMAGE_DOWNLOAD_DIR
  process.env.DSH_IMAGE_DOWNLOAD_DIR = path.join(root, 'nested')
  try {
    assert.equal(await downloadSaveDirectory(), path.join(root, 'nested'))
    assert.equal((await fs.stat(path.join(root, 'nested'))).isDirectory(), true)
  } finally {
    if (previous === undefined) delete process.env.DSH_IMAGE_DOWNLOAD_DIR
    else process.env.DSH_IMAGE_DOWNLOAD_DIR = previous
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('albumSaveDirectory honors the host override', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-album-dir-'))
  const previous = process.env.DSH_IMAGE_ALBUM_DIR
  process.env.DSH_IMAGE_ALBUM_DIR = path.join(root, 'album')
  try {
    assert.equal(await albumSaveDirectory(), path.join(root, 'album'))
    assert.equal((await fs.stat(path.join(root, 'album'))).isDirectory(), true)
  } finally {
    if (previous === undefined) delete process.env.DSH_IMAGE_ALBUM_DIR
    else process.env.DSH_IMAGE_ALBUM_DIR = previous
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('openFolderInFileManager reports unavailable without crashing', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-open-'))
  try {
    const result = await openFolderInFileManager(root, { platform: 'linux', env: { PATH: '' } })
    assert.equal(result.opened, false)
    assert.equal(result.path, root)
    assert.match(String(result.message), /No system file manager/)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('a launcher spawn error is reported instead of becoming an uncaught exception', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-open-bad-'))
  try {
    const launcher = path.join(root, 'xdg-open')
    await fs.writeFile(launcher, '#!/nonexistent/dsh-imagegen-interpreter\n', { mode: 0o755 })
    const result = await openFolderInFileManager(root, { platform: 'linux', env: { PATH: root } })
    assert.equal(result.opened, false)
    assert.equal(result.path, root)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
