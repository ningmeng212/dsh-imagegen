/**
 * Minimal ZIP writer (stored / uncompressed entries) for exporting a batch of
 * images without adding a compression dependency. Images are already
 * compressed, so storing them verbatim is the right trade-off; the archive
 * remains a normal .zip readable by every extractor.
 */

export interface ZipStoreEntry {
  name: string
  data: Uint8Array
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
})()

/** Start an incremental CRC32 calculation (raw state). */
export function crc32Init(): number {
  return 0xffffffff
}

/** Fold one chunk into an incremental CRC32 calculation. */
export function crc32Update(crc: number, data: Uint8Array): number {
  let value = crc
  for (let index = 0; index < data.length; index += 1) value = CRC_TABLE[(value ^ data[index]!) & 0xff]! ^ (value >>> 8)
  return value
}

/** Finalize an incremental CRC32 calculation. */
export function crc32Final(crc: number): number {
  return (crc ^ 0xffffffff) >>> 0
}

export function crc32(data: Uint8Array): number {
  return crc32Final(crc32Update(crc32Init(), data))
}

function uniqueNames(entries: ZipStoreEntry[]): string[] {
  const seen = new Map<string, number>()
  return entries.map(entry => {
    const baseName = entry.name.trim() === '' ? 'image' : entry.name
    const count = seen.get(baseName) ?? 0
    seen.set(baseName, count + 1)
    if (count === 0) return baseName
    const dot = baseName.lastIndexOf('.')
    return dot > 0 ? `${baseName.slice(0, dot)}-${count + 1}${baseName.slice(dot)}` : `${baseName}-${count + 1}`
  })
}

export function createZipStore(entries: ZipStoreEntry[]): Uint8Array {
  const encoder = new TextEncoder()
  const names = uniqueNames(entries)
  const prepared = entries.map((entry, index) => ({
    name: encoder.encode(names[index]!),
    data: entry.data,
  }))
  const localSize = prepared.reduce((sum, entry) => sum + 30 + entry.name.length + entry.data.length, 0)
  const centralSize = prepared.reduce((sum, entry) => sum + 46 + entry.name.length, 0)
  const total = localSize + centralSize + 22
  const output = new Uint8Array(total)
  const view = new DataView(output.buffer)
  let offset = 0
  const localOffsets: number[] = []
  for (const entry of prepared) {
    localOffsets.push(offset)
    const crc = crc32(entry.data)
    view.setUint32(offset, 0x04034b50, true)
    view.setUint16(offset + 4, 20, true)
    view.setUint16(offset + 6, 0x0800, true) // UTF-8 names
    view.setUint16(offset + 8, 0, true) // stored
    view.setUint16(offset + 10, 0, true)
    view.setUint16(offset + 12, 0, true)
    view.setUint32(offset + 14, crc, true)
    view.setUint32(offset + 18, entry.data.length, true)
    view.setUint32(offset + 22, entry.data.length, true)
    view.setUint16(offset + 26, entry.name.length, true)
    view.setUint16(offset + 28, 0, true)
    output.set(entry.name, offset + 30)
    output.set(entry.data, offset + 30 + entry.name.length)
    offset += 30 + entry.name.length + entry.data.length
  }
  const centralOffset = offset
  for (let index = 0; index < prepared.length; index += 1) {
    const entry = prepared[index]!
    const crc = crc32(entry.data)
    view.setUint32(offset, 0x02014b50, true)
    view.setUint16(offset + 4, 20, true)
    view.setUint16(offset + 6, 20, true)
    view.setUint16(offset + 8, 0x0800, true)
    view.setUint16(offset + 10, 0, true)
    view.setUint16(offset + 12, 0, true)
    view.setUint16(offset + 14, 0, true)
    view.setUint32(offset + 16, crc, true)
    view.setUint32(offset + 20, entry.data.length, true)
    view.setUint32(offset + 24, entry.data.length, true)
    view.setUint16(offset + 28, entry.name.length, true)
    view.setUint16(offset + 30, 0, true)
    view.setUint16(offset + 32, 0, true)
    view.setUint16(offset + 34, 0, true)
    view.setUint16(offset + 36, 0, true)
    view.setUint32(offset + 38, 0, true)
    view.setUint32(offset + 42, localOffsets[index]!, true)
    output.set(entry.name, offset + 46)
    offset += 46 + entry.name.length
  }
  view.setUint32(offset, 0x06054b50, true)
  view.setUint16(offset + 4, 0, true)
  view.setUint16(offset + 6, 0, true)
  view.setUint16(offset + 8, prepared.length, true)
  view.setUint16(offset + 10, prepared.length, true)
  view.setUint32(offset + 12, centralSize, true)
  view.setUint32(offset + 16, centralOffset, true)
  view.setUint16(offset + 20, 0, true)
  return output
}
