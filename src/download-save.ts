/**
 * Save browser downloads on the host's phone-visible storage.
 *
 * DSH-Go runs the engine inside a proot where the Android WebView cannot
 * reliably download Blob URLs. The host still sees the shared storage at
 * /sdcard, so a download can be handed to the engine and written to the same
 * Download/DSH-Go folder that other DSH-Go files use.
 */

import { mkdir, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/** Largest single browser download accepted by the host save route. */
export const MAX_DOWNLOAD_BYTES = 256 * 1024 * 1024

/** Directory used by DSH-Go for user-visible files. */
export const PHONE_DOWNLOAD_DIRECTORY = '/sdcard/Download/DSH-Go'

/** Directory picked up by the phone's system gallery app. */
export const PHONE_ALBUM_DIRECTORY = '/sdcard/Pictures/DSH-Go'

/** Host-side directory override, primarily for tests and unusual installs. */
function configuredDirectory(): string | undefined {
  const configured = process.env.DSH_IMAGE_DOWNLOAD_DIR?.trim()
  return configured === undefined || configured === '' ? undefined : configured
}

/**
 * Resolve a writable directory that the phone user can reach, or undefined when
 * this host has no shared phone storage (for example a desktop or remote host).
 */
export async function downloadSaveDirectory(): Promise<string | undefined> {
  const configured = configuredDirectory()
  if (configured !== undefined) {
    try {
      await mkdir(configured, { recursive: true })
      return configured
    } catch {
      return undefined
    }
  }
  try {
    const shared = await stat(path.dirname(PHONE_DOWNLOAD_DIRECTORY))
    if (!shared.isDirectory()) return undefined
    await mkdir(PHONE_DOWNLOAD_DIRECTORY, { recursive: true })
    return PHONE_DOWNLOAD_DIRECTORY
  } catch {
    return undefined
  }
}

/**
 * Resolve a writable album directory (visible to the phone gallery) or
 * undefined when there is no shared storage and no Pictures folder. An
 * explicit `DSH_IMAGE_ALBUM_DIR` override always wins (tests, unusual installs).
 */
export async function albumSaveDirectory(): Promise<string | undefined> {
  const configured = process.env.DSH_IMAGE_ALBUM_DIR?.trim()
  const target = configured !== undefined && configured !== '' ? configured : PHONE_ALBUM_DIRECTORY
  if (configured !== undefined && configured !== '') {
    try {
      await mkdir(target, { recursive: true })
      return target
    } catch {
      return undefined
    }
  }
  try {
    const shared = await stat('/sdcard/Pictures')
    if (shared.isDirectory()) {
      await mkdir(target, { recursive: true })
      return target
    }
  } catch {
    // Fall through to the desktop Pictures directory below.
  }
  try {
    const pictures = path.join(os.homedir(), 'Pictures')
    if ((await stat(pictures)).isDirectory()) {
      const desktopAlbum = path.join(pictures, 'DSH-Go')
      await mkdir(desktopAlbum, { recursive: true })
      return desktopAlbum
    }
  } catch {
    // No Pictures directory on this host.
  }
  return undefined
}

/** Keep only a safe basename, preserving useful Unicode names. */
export function safeDownloadName(requested: string): string {
  const base = requested.split(/[\\/]/).pop() ?? ''
  let name = base
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  if (name === '') return 'dsh-image'
  if (name.length > 180) {
    const extension = path.extname(name)
    const stem = name.slice(0, name.length - extension.length)
    name = `${stem.slice(0, Math.max(1, 180 - extension.length))}${extension.slice(0, 32)}`
  }
  return name
}

/** Save bytes without overwriting an existing download; returns the final name. */
export async function saveDownloadBuffer(
  data: Uint8Array,
  requestedName: string,
  directory: string,
): Promise<{ path: string; fileName: string }> {
  await mkdir(directory, { recursive: true })
  const name = safeDownloadName(requestedName)
  const extension = path.extname(name)
  const stem = name.slice(0, name.length - extension.length) || 'dsh-image'
  for (let index = 1; index <= 999; index += 1) {
    const candidate = index === 1 ? name : `${stem}-${index}${extension}`
    const destination = path.join(directory, candidate)
    try {
      await writeFile(destination, data, { flag: 'wx', mode: 0o644 })
      return { path: destination, fileName: candidate }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error('too many files with the same name')
}
