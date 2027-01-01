/**
 * PNG provenance metadata: embed the prompt, model and parameters into PNG
 * iTXt chunks when the user downloads an image, and read them back for the
 * in-app "generation info" view. Pure Uint8Array code so it runs in the
 * browser and in node tests alike; non-PNG payloads pass through untouched.
 */

import { PLUGIN_VERSION, type GeneratedImage } from '../protocol.ts'

export const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const
export const METADATA_KEY_PREFIX = 'dsh-imagegen.'

export interface ProvenanceSource {
  prompt?: string
  model?: string
  channel?: string
  channelId?: string
  size?: string
  quality?: string
  qualityTier?: string
  detail?: string
  mode?: string
  n?: number
  id?: string
  createdAt?: number
}

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (bytes[index] !== PNG_SIGNATURE[index]) return false
  }
  return true
}

let crcTable: Uint32Array | undefined

function crc32(bytes: Uint8Array): number {
  if (crcTable === undefined) {
    const table = new Uint32Array(256)
    for (let n = 0; n < 256; n += 1) {
      let c = n
      for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c >>> 0
    }
    crcTable = table
  }
  let crc = 0xffffffff
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0
}

function writeUint32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >>> 24) & 0xff
  bytes[offset + 1] = (value >>> 16) & 0xff
  bytes[offset + 2] = (value >>> 8) & 0xff
  bytes[offset + 3] = value & 0xff
}

function decodeLatin1(bytes: Uint8Array, start: number, length: number): string {
  let result = ''
  for (let index = 0; index < length; index += 1) result += String.fromCharCode(bytes[start + index]!)
  return result
}

function encodeLatin1(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index) & 0xff
  return bytes
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const result = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

interface PngChunk {
  type: string
  /** Chunk slice including length, type, data and CRC. */
  start: number
  end: number
  dataStart: number
  dataEnd: number
}

function parseChunks(bytes: Uint8Array): PngChunk[] | undefined {
  if (!isPngBytes(bytes)) return undefined
  const chunks: PngChunk[] = []
  let offset: number = PNG_SIGNATURE.length
  while (offset + 12 <= bytes.length) {
    const length = readUint32(bytes, offset)
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    const end = dataEnd + 4
    if (end > bytes.length) return undefined
    const type = decodeLatin1(bytes, offset + 4, 4)
    chunks.push({ type, start: offset, end, dataStart, dataEnd })
    offset = end
    if (type === 'IEND') break
  }
  if (chunks.length === 0 || chunks[chunks.length - 1]!.type !== 'IEND') return undefined
  return chunks
}

function buildChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length)
  writeUint32(chunk, 0, data.length)
  chunk.set(encodeLatin1(type), 4)
  chunk.set(data, 8)
  writeUint32(chunk, 8 + data.length, crc32(chunk.subarray(4, 8 + data.length)))
  return chunk
}

function buildITxt(keyword: string, text: string): Uint8Array {
  const keywordBytes = encodeLatin1(keyword)
  const textBytes = new TextEncoder().encode(text)
  const data = new Uint8Array(keywordBytes.length + 5 + textBytes.length)
  data.set(keywordBytes, 0)
  // NUL terminator, compression flag 0, compression method 0, empty language
  // tag and empty translated keyword each terminate with their own NUL.
  let offset = keywordBytes.length
  for (let index = 0; index < 5; index += 1) data[offset + index] = 0
  offset += 5
  data.set(textBytes, offset)
  return buildChunk('iTXt', data)
}

function normalizeKey(key: string): string {
  return key.trim().replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '')
}

function metadataKeyword(type: string, data: Uint8Array, dataStart: number, dataEnd: number): string | undefined {
  if (type !== 'tEXt' && type !== 'iTXt') return undefined
  for (let index = dataStart; index < dataEnd; index += 1) {
    if (data[index] !== 0) continue
    const keyword = decodeLatin1(data, dataStart, index - dataStart)
    return keyword.startsWith(METADATA_KEY_PREFIX) ? keyword : undefined
  }
  return undefined
}

/**
 * Embed `dsh-imagegen.*` metadata as PNG iTXt chunks before IEND. Existing
 * metadata chunks from this plugin are replaced; all other chunks (including
 * pixels and other tools' text chunks) are preserved byte-for-byte.
 */
export function embedPngMetadata(bytes: Uint8Array, metadata: Readonly<Record<string, string | number | undefined>>): Uint8Array {
  const chunks = parseChunks(bytes)
  if (chunks === undefined) return bytes
  const entries = Object.entries(metadata)
    .map(([key, value]) => [normalizeKey(key), typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value] as const)
    .filter(([key, value]) => key !== '' && typeof value === 'string' && value.trim() !== '')
  const metadataChunks = entries.map(([key, value]) => buildITxt(`${METADATA_KEY_PREFIX}${key}`, value!))
  const parts: Uint8Array[] = [bytes.subarray(0, PNG_SIGNATURE.length)]
  for (const chunk of chunks) {
    if (metadataKeyword(chunk.type, bytes, chunk.dataStart, chunk.dataEnd) !== undefined) continue
    if (chunk.type === 'IEND') {
      for (const metadataChunk of metadataChunks) parts.push(metadataChunk)
    }
    parts.push(bytes.subarray(chunk.start, chunk.end))
  }
  return concatBytes(parts)
}

/** Read back the plugin's PNG metadata, keyed without the plugin prefix. */
export function readPngMetadata(bytes: Uint8Array): Record<string, string> {
  const chunks = parseChunks(bytes)
  const result: Record<string, string> = {}
  if (chunks === undefined) return result
  for (const chunk of chunks) {
    if (chunk.type !== 'tEXt' && chunk.type !== 'iTXt') continue
    let keywordEnd = -1
    for (let index = chunk.dataStart; index < chunk.dataEnd; index += 1) {
      if (bytes[index] === 0) { keywordEnd = index; break }
    }
    if (keywordEnd < 0) continue
    const keyword = decodeLatin1(bytes, chunk.dataStart, keywordEnd - chunk.dataStart)
    if (!keyword.startsWith(METADATA_KEY_PREFIX)) continue
    const key = keyword.slice(METADATA_KEY_PREFIX.length)
    if (chunk.type === 'tEXt') {
      result[key] = decodeLatin1(bytes, keywordEnd + 1, chunk.dataEnd - keywordEnd - 1)
      continue
    }
    // iTXt: keyword NUL compressionFlag compressionMethod language NUL translated NUL text
    const flagIndex = keywordEnd + 1
    const flag = bytes[flagIndex]
    if (flag !== 0) continue
    let offset = flagIndex + 2
    const languageEnd = findZero(bytes, offset, chunk.dataEnd)
    if (languageEnd < 0) continue
    offset = languageEnd + 1
    const translatedEnd = findZero(bytes, offset, chunk.dataEnd)
    if (translatedEnd < 0) continue
    const textBytes = bytes.subarray(translatedEnd + 1, chunk.dataEnd)
    result[key] = new TextDecoder().decode(textBytes)
  }
  return result
}

function findZero(bytes: Uint8Array, start: number, end: number): number {
  for (let index = start; index < end; index += 1) {
    if (bytes[index] === 0) return index
  }
  return -1
}

/** Build the embeddable provenance record for a generated image and its source. */
export function imageProvenance(
  image: Partial<GeneratedImage> | undefined,
  source?: ProvenanceSource | undefined,
): Record<string, string> {
  const result: Record<string, string> = {}
  const add = (key: string, value: unknown): void => {
    if (typeof value === 'string' && value.trim() !== '') result[key] = value
  }
  add('generator', 'dsh-imagegen')
  add('version', PLUGIN_VERSION)
  add('prompt', source?.prompt)
  add('revisedPrompt', image?.revisedPrompt)
  add('model', source?.model ?? image?.model)
  add('channel', source?.channel ?? image?.channel)
  add('channelId', source?.channelId ?? image?.channelId)
  add('size', source?.size)
  add('quality', source?.quality)
  add('qualityTier', source?.qualityTier)
  add('detail', source?.detail)
  add('mode', source?.mode)
  if (typeof source?.n === 'number' && Number.isFinite(source.n)) add('n', String(source.n))
  if (typeof source?.createdAt === 'number' && Number.isFinite(source.createdAt)) add('createdAt', new Date(source.createdAt).toISOString())
  add('historyId', source?.id ?? image?.historyId)
  if (typeof image?.durationMs === 'number' && Number.isFinite(image.durationMs)) add('durationMs', String(Math.round(image.durationMs)))
  return result
}
