/** In-memory edit references; history restores their persisted bytes. */
import { useEffect, useRef, useState } from 'react'
import { EDIT_REFERENCE_LIMIT, EDIT_REFERENCE_MAX_BYTES, EDIT_REFERENCE_TOTAL_BYTES, upstreamEditReferenceLimit } from '../edit-reference-policy.ts'
import type { ChannelConfig } from '../protocol.ts'
import { tt } from './helpers.ts'

export { EDIT_REFERENCE_LIMIT, EDIT_REFERENCE_MAX_BYTES, EDIT_REFERENCE_TOTAL_BYTES } from '../edit-reference-policy.ts'
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const CONVERTIBLE_TYPES = new Set(['image/avif', 'image/heic', 'image/heif'])
const CONVERTIBLE_EXTENSION = /\.(?:avif|heic|heif)$/i
/** File-picker filter shared by every edit-reference upload surface. */
export const REFERENCE_INPUT_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/heic,image/heif,.avif,.heic,.heif'
export interface EditReference { id: string; name: string; dataUrl: string; bytes: number; parentId?: string; parentImageIndex?: number }
export type ReferencePasteResult = 'added' | 'empty' | 'cancelled'

/** Current adapter capabilities, not a claim about every vendor's API. */
export function editReferenceLimit(model: string, channel?: Partial<ChannelConfig>): number {
  const upstream = channel?.models?.find(item => item.alias === model)?.id || model
  return upstreamEditReferenceLimit(upstream, channel)
}

export function clipboardImageFiles(data: DataTransfer | null): File[] {
  if (!data) return []
  const files = Array.from(data.files ?? []).filter(file => file.type.startsWith('image/'))
  if (files.length > 0) return files
  return Array.from(data.items ?? []).filter(item => item.kind === 'file' && item.type.startsWith('image/')).flatMap(item => {
    const file = item.getAsFile()
    return file ? [file] : []
  })
}

/** Prefer one supported representation per clipboard item to avoid adding a
 *  copied image twice when the browser exposes both PNG and JPEG formats. */
export async function readClipboardImageFiles(clipboard: Pick<Clipboard, 'read'> | undefined): Promise<File[]> {
  if (typeof clipboard?.read !== 'function') throw new Error(tt('edit.pasteUnavailable'))
  const items = await clipboard.read()
  return Promise.all(items.flatMap((item, index) => {
    const type = item.types.find(type => IMAGE_TYPES.has(type) || CONVERTIBLE_TYPES.has(type))
    if (type === undefined) return []
    const extension = type === 'image/jpeg' ? 'jpg' : type.slice('image/'.length)
    return [item.getType(type).then(blob => new File([blob], `clipboard-${index + 1}.${extension}`, { type }))]
  }))
}

/** Whether a picked file can become a reference: directly or after decoding. */
export function isReferenceCandidate(file: Pick<File, 'type' | 'name'>): boolean {
  return IMAGE_TYPES.has(file.type) || CONVERTIBLE_TYPES.has(file.type) || CONVERTIBLE_EXTENSION.test(file.name)
}

/**
 * HEIC/HEIF/AVIF are common phone gallery formats but the Images API and our
 * base64 envelope expect PNG/JPEG/WEBP/GIF. Decode with the browser's own codec
 * (AVIF is built in; HEIC works wherever the platform decodes it) and
 * re-encode as JPEG before the normal size-limit checks.
 */
async function normalizeReferenceFile(file: File): Promise<File> {
  if (IMAGE_TYPES.has(file.type)) return file
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const width = image.naturalWidth
    const height = image.naturalHeight
    if (width === 0 || height === 0) throw new Error('image decode failed')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('canvas unavailable')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => { result === null ? reject(new Error('image encode failed')) : resolve(result) }, 'image/jpeg', 0.92)
    })
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg'
    return new File([blob], name, { type: 'image/jpeg' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('image read failed'))
    reader.onerror = reader.onabort = () => reject(new Error('image read failed'))
    reader.readAsDataURL(file)
  })
}

/** Serial batches preserve selection order even when FileReader finishes out
 * of order. Clear/unmount invalidates in-flight work so old files cannot return. */
export function useEditReferences(onError: (message: string | null) => void, maxImages: () => number = () => EDIT_REFERENCE_LIMIT) {
  const [images, setImages] = useState<EditReference[]>([])
  const [reading, setReading] = useState(false)
  const current = useRef<EditReference[]>([])
  const queue = useRef(Promise.resolve())
  const epoch = useRef(0)
  const pending = useRef(0)
  const nextId = useRef(0)
  const report = useRef(onError)
  report.current = onError
  useEffect(() => () => { epoch.current += 1 }, [])

  const commit = (next: EditReference[]): void => { current.current = next; setImages(next) }
  const clear = (): void => {
    epoch.current += 1
    pending.current = 0
    queue.current = Promise.resolve()
    commit([])
    setReading(false)
    report.current(null)
  }
  const remove = (id: string): void => { commit(current.current.filter(image => image.id !== id)) }
  const add = (files: Iterable<File> | ArrayLike<File>): void => {
    const incoming = Array.from(files)
    if (incoming.length === 0) return
    const version = epoch.current
    pending.current += 1
    setReading(true)
    report.current(null)
    queue.current = queue.current.then(async () => {
      if (version !== epoch.current) return
      const warnings = new Set<string>()
      const valid = incoming.filter(file => {
        if (!isReferenceCandidate(file) || file.size > EDIT_REFERENCE_MAX_BYTES || file.size === 0) {
          warnings.add(tt('edit.invalidFiles'))
          return false
        }
        return true
      })
      const limit = maxImages()
      const slots = Math.max(0, limit - current.current.length)
      if (valid.length > slots) warnings.add(tt('edit.limitReached', { count: limit }))
      const candidates = valid.slice(0, slots)
      const loaded = await Promise.allSettled(candidates.map(async file => {
        const normalized = await normalizeReferenceFile(file)
        if (normalized.size === 0 || normalized.size > EDIT_REFERENCE_MAX_BYTES) throw new Error('invalid-size')
        return { file: normalized, dataUrl: await readFile(normalized) }
      }))
      if (version !== epoch.current) return
      const additions: EditReference[] = []
      let bytes = current.current.reduce((sum, image) => sum + image.bytes, 0)
      loaded.forEach((result, index) => {
        if (result.status === 'rejected') {
          warnings.add(result.reason instanceof Error && result.reason.message === 'invalid-size' ? tt('edit.invalidFiles')
            : candidates[index] !== undefined && !IMAGE_TYPES.has(candidates[index]!.type) ? tt('edit.unsupportedFormat') : tt('edit.readFailed'))
          return
        }
        if (bytes + result.value.file.size > EDIT_REFERENCE_TOTAL_BYTES) { warnings.add(tt('edit.totalTooLarge')); return }
        bytes += result.value.file.size
        additions.push({ id: `edit-ref-${++nextId.current}`, dataUrl: result.value.dataUrl, name: result.value.file.name, bytes: result.value.file.size })
      })
      commit([...current.current, ...additions])
      if (warnings.size > 0) report.current([...warnings].join(' '))
    }).catch(() => {
      if (version === epoch.current) report.current(tt('edit.readFailed'))
    }).finally(() => {
      if (version !== epoch.current) return
      pending.current -= 1
      if (pending.current === 0) setReading(false)
    })
  }
  const paste = async (clipboard: Pick<Clipboard, 'read'> | undefined, signal: AbortSignal): Promise<ReferencePasteResult> => {
    const version = epoch.current
    const files = await readClipboardImageFiles(clipboard)
    // The parent can clear references (for example, New creation) while the
    // clipboard permission/read is pending, even if the uploader stays mounted.
    if (signal.aborted || version !== epoch.current) return 'cancelled'
    if (files.length === 0) return 'empty'
    add(files)
    return 'added'
  }
  const replace = (image: Omit<EditReference, 'id'>): void => {
    if (image.bytes > EDIT_REFERENCE_MAX_BYTES) { report.current(tt('edit.invalidFiles')); return }
    clear()
    commit([{ ...image, id: `edit-ref-${++nextId.current}` }])
  }
  const restore = (references: Omit<EditReference, 'id'>[]): void => {
    clear()
    commit(references.map(image => ({ ...image, id: `edit-ref-${++nextId.current}` })))
  }
  return { images, reading, add, paste, remove, clear, replace, restore }
}
