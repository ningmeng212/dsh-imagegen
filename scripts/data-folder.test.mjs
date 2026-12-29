import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'
import { setImageDataRoot } from '../src/image-storage-path.ts'
import { DataFolderError, dataFolderRoot, listDataFolder, readDataFolderFile } from '../src/data-folder.ts'

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-imagegen-data-folder-'))
setImageDataRoot(root)
after(async () => { await fs.rm(root, { recursive: true, force: true }) })

async function write(relative, content) {
  const target = path.join(root, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, content)
}

test('listDataFolder maps folders and lists directories before files', async () => {
  await write('images/z.png', Buffer.from([1, 2, 3]))
  await write('images/sub/a.txt', 'a')
  await write('gallery/g.png', Buffer.from([4]))
  assert.equal(dataFolderRoot('history'), path.join(root, 'images'))
  const history = await listDataFolder('history')
  assert.deepEqual(history.entries.map(entry => [entry.name, entry.directory]), [['sub', true], ['z.png', false]])
  assert.equal(history.path, path.join(root, 'images'))
  assert.equal(history.relativePath, '')
  const rootListing = await listDataFolder('root')
  assert.ok(rootListing.entries.some(entry => entry.name === 'images' && entry.directory))
  const nested = await listDataFolder('history', 'sub')
  assert.deepEqual(nested.entries.map(entry => entry.name), ['a.txt'])
  assert.equal(nested.relativePath, 'sub')
})

test('readDataFolderFile returns bytes with image MIME', async () => {
  const file = await readDataFolderFile('history', 'z.png')
  assert.deepEqual([...file.data], [1, 2, 3])
  assert.equal(file.mime, 'image/png')
  assert.equal(file.name, 'z.png')
  assert.equal(file.size, 3)
})

test('data folder helpers reject traversal, missing files and symlink escapes', async () => {
  await assert.rejects(() => listDataFolder('history', '../outside'), error => error instanceof DataFolderError && error.code === 'invalid-path')
  await assert.rejects(() => readDataFolderFile('history', '../secret.png'), error => error instanceof DataFolderError && error.code === 'invalid-path')
  await assert.rejects(() => readDataFolderFile('history', ''), error => error instanceof DataFolderError && error.code === 'invalid-path')
  await assert.rejects(() => readDataFolderFile('history', 'missing.png'), error => error instanceof DataFolderError && error.code === 'not-found')
  const outside = path.join(root, '..', `outside-${path.basename(root)}.png`)
  await fs.writeFile(outside, Buffer.from([9]))
  try {
    await fs.symlink(outside, path.join(root, 'images', 'link.png'))
    const listing = await listDataFolder('history')
    assert.equal(listing.entries.some(entry => entry.name === 'link.png'), false)
    await assert.rejects(() => readDataFolderFile('history', 'link.png'), error => error instanceof DataFolderError && error.code !== undefined)
  } finally {
    await fs.rm(outside, { force: true })
  }
})
