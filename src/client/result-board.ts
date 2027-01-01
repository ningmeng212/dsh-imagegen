/**
 * Shared helper for the two result surfaces.
 *
 * The studio board (StudioResults) and the plain history/gallery grid in the
 * panel show the same pictures with different card chrome; downloads have to
 * behave identically on both, so the original-bytes download lives here.
 *
 * Downloads deliberately go through a Blob URL instead of a `data:` URL. A
 * 7.5 MB PNG becomes a ~10 MB base64 string, and Chromium can leave a 0-byte
 * file behind when that URL meets the "Save as" dialog (#108). Blob URLs keep
 * the bytes in the browser's blob store and let the download start without
 * decoding a giant data URL.
 */

import { DOWNLOAD_API, type GeneratedImage } from '../protocol.ts'
import { embedPngMetadata, imageProvenance, type ProvenanceSource } from './png-metadata.ts'

/** Fired after a host-side download attempt so the panel can show a toast. */
export const DOWNLOAD_NOTICE_EVENT = 'dsh-imagegen:download-notice'

export interface DownloadNoticeDetail {
  saved: boolean
  path?: string
  fileName?: string
  error?: string
  fallback?: boolean
  kind?: 'download' | 'album' | 'share'
}

function notifyDownload(detail: DownloadNoticeDetail): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<DownloadNoticeDetail>(DOWNLOAD_NOTICE_EVENT, { detail }))
  }
}

function isMobileClient(): boolean {
  return typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
}

let capabilityRequest: Promise<boolean> | null = null

async function hostSaveAvailable(): Promise<boolean> {
  if (capabilityRequest === null) {
    capabilityRequest = fetch(DOWNLOAD_API.capabilities, { method: 'GET' })
      .then(async response => {
        if (!response.ok) return false
        const body = await response.json() as { capable?: unknown }
        return body.capable === true
      })
      .catch(() => false)
  }
  return capabilityRequest
}

async function saveToHost(blob: Blob, filename: string): Promise<boolean> {
  if (!isMobileClient() || !(await hostSaveAvailable())) return false
  const response = await fetch(`${DOWNLOAD_API.save}?name=${encodeURIComponent(filename)}`, {
    method: 'POST',
    headers: { 'content-type': blob.type || 'application/octet-stream' },
    body: blob,
  })
  let body: { ok?: unknown; path?: unknown; fileName?: unknown; message?: unknown } | null = null
  try {
    body = await response.json() as { ok?: unknown; path?: unknown; fileName?: unknown; message?: unknown }
  } catch {
    // The status below carries the failure when the body is not JSON.
  }
  if (!response.ok || body?.ok !== true || typeof body.path !== 'string') {
    throw new Error(typeof body?.message === 'string' ? body.message : `HTTP ${response.status}`)
  }
  notifyDownload({
    saved: true,
    path: body.path,
    fileName: typeof body.fileName === 'string' ? body.fileName : filename,
  })
  return true
}

function extensionOf(mime: string): string {
  switch (mime.split(';')[0]!.trim()) {
    case 'image/jpeg': return 'jpg'
    case 'image/webp': return 'webp'
    case 'image/gif': return 'gif'
    default: return 'png'
  }
}

/** Decode base64 image bytes without turning the whole payload into a data URL. */
export function bytesFromBase64(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/**
 * Save one Blob under a readable name. The object URL is revoked later, not
 * immediately: the save dialog reads it asynchronously, and revoking during
 * that window is another way to end up with an empty file.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  if (isMobileClient()) {
    void saveToHost(blob, filename).then(saved => {
      if (!saved) browserDownload(blob, filename)
    }).catch(error => {
      notifyDownload({
        saved: false,
        fallback: true,
        error: error instanceof Error ? error.message : String(error),
      })
      browserDownload(blob, filename)
    })
    return
  }
  browserDownload(blob, filename)
}

function browserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => { URL.revokeObjectURL(url) }, 60_000)
}

/** Build the downloadable image blob; PNGs carry provenance metadata. */
function imageDownloadBlob(image: GeneratedImage, name: string, source?: ProvenanceSource): { blob: Blob; fileName: string } {
  const original = bytesFromBase64(image.b64)
  const bytes = image.mime.toLowerCase().includes('png')
    ? embedPngMetadata(original, imageProvenance(image, source))
    : original
  const copy = new Uint8Array(bytes)
  return {
    blob: new Blob([copy.buffer], { type: image.mime }),
    fileName: `${name}.${extensionOf(image.mime)}`,
  }
}

/** Download the original bytes (never a re-encoded copy).
 *
 * PNG downloads carry the prompt and parameters in `dsh-imagegen.*` metadata
 * chunks so the file stays self-describing; other formats pass through. */
export function downloadImage(image: GeneratedImage, name: string, source?: ProvenanceSource): void {
  const { blob, fileName } = imageDownloadBlob(image, name, source)
  downloadBlob(blob, fileName)
}

/**
 * Save an image into the phone's gallery-visible album directory through the
 * host. Falls back to the normal download when no album directory exists.
 */
export async function saveImageToAlbum(image: GeneratedImage, name: string, source?: ProvenanceSource): Promise<void> {
  const { blob, fileName } = imageDownloadBlob(image, name, source)
  let response: Response
  try {
    response = await fetch(`${DOWNLOAD_API.album}?name=${encodeURIComponent(fileName)}`, {
      method: 'POST',
      headers: { 'content-type': blob.type || 'application/octet-stream' },
      body: blob,
    })
  } catch (error) {
    notifyDownload({ saved: false, fallback: true, kind: 'album', error: error instanceof Error ? error.message : String(error) })
    downloadBlob(blob, fileName)
    return
  }
  let body: { ok?: unknown; path?: unknown; fileName?: unknown; message?: unknown } | null = null
  try {
    body = await response.json() as { ok?: unknown; path?: unknown; fileName?: unknown; message?: unknown }
  } catch {
    // Non-JSON error bodies fall through to the status check below.
  }
  if (!response.ok || body?.ok !== true || typeof body.path !== 'string') {
    notifyDownload({
      saved: false,
      fallback: true,
      kind: 'album',
      error: typeof body?.message === 'string' ? body.message : `HTTP ${response.status}`,
    })
    downloadBlob(blob, fileName)
    return
  }
  notifyDownload({
    saved: true,
    kind: 'album',
    path: body.path,
    fileName: typeof body.fileName === 'string' ? body.fileName : fileName,
  })
}

/**
 * Hand the image to the system share sheet when the WebView supports
 * navigator.share with files; otherwise fall back to saving it to the album.
 */
export async function shareImageWithSystem(image: GeneratedImage, name: string, source?: ProvenanceSource): Promise<void> {
  const { blob, fileName } = imageDownloadBlob(image, name, source)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File === 'function') {
    try {
      const file = new File([blob], fileName, { type: blob.type || 'image/png' })
      const payload = { files: [file], title: fileName }
      const canShare = typeof navigator.canShare !== 'function' || navigator.canShare(payload)
      if (canShare) {
        await navigator.share(payload)
        return
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      // Unsupported or blocked share: fall back to the album below.
    }
  }
  await saveImageToAlbum(image, name, source)
}

/**
 * Download an already-addressable image (gallery route, canvas asset, remote
 * preview). The bytes are fetched first so the browser never has to treat a
 * `data:` URL as a file, and a failed fetch can be surfaced instead of quietly
 * producing an empty download.
 */
export async function downloadUrl(url: string, filename: string, source?: ProvenanceSource): Promise<void> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`)
  const blob = await response.blob()
  if (source === undefined) {
    downloadBlob(blob, filename)
    return
  }
  const isPng = (blob.type || '').toLowerCase().includes('png') || filename.toLowerCase().endsWith('.png')
  if (!isPng) {
    downloadBlob(blob, filename)
    return
  }
  const stamped = embedPngMetadata(new Uint8Array(await blob.arrayBuffer()), imageProvenance(undefined, source))
  const copy = new Uint8Array(stamped)
  downloadBlob(new Blob([copy.buffer], { type: blob.type || 'image/png' }), filename)
}

/** File extension for a MIME type, for callers that build their own names. */
export function imageExtension(mime: string): string {
  return extensionOf(mime)
}
