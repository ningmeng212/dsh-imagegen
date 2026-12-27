/** Open a host directory in the platform file manager without crashing when none exists. */

import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'

export interface OpenFolderResult {
  opened: boolean
  path: string
  message?: string
}

interface Launcher {
  file: string
  args: string[]
}

function launchers(platform: string, env: NodeJS.ProcessEnv): Launcher[] {
  if (platform === 'win32') {
    const root = env.SystemRoot ?? 'C:\\Windows'
    return [{ file: path.join(root, 'explorer.exe'), args: [] }]
  }
  if (platform === 'darwin') {
    return [{ file: '/usr/bin/open', args: [] }, { file: 'open', args: [] }]
  }
  const candidates: Launcher[] = [
    { file: 'xdg-open', args: [] },
    { file: 'gio', args: ['open'] },
    { file: 'kde-open5', args: [] },
    { file: 'gnome-open', args: [] },
  ]
  return candidates
}

async function resolveExecutable(file: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  if (path.isAbsolute(file)) {
    try {
      await access(file, constants.X_OK)
      return file
    } catch {
      return undefined
    }
  }
  const directories = env.PATH?.split(path.delimiter).filter(Boolean) ?? []
  for (const directory of directories) {
    const candidate = path.join(directory, file)
    try {
      await access(candidate, constants.X_OK)
      return candidate
    } catch {
      // Keep looking through PATH.
    }
  }
  return undefined
}

function launch(executable: string, launcher: Launcher, directory: string): Promise<OpenFolderResult> {
  return new Promise(resolve => {
    let settled = false
    let child: ReturnType<typeof spawn>
    const finish = (result: OpenFolderResult): void => {
      if (settled) return
      settled = true
      resolve(result)
    }
    try {
      child = spawn(executable, [...launcher.args, directory], { detached: true, stdio: 'ignore' })
    } catch (error) {
      finish({ opened: false, path: directory, message: error instanceof Error ? error.message : String(error) })
      return
    }
    // A missing binary arrives asynchronously as an 'error' event. Without a
    // listener Node turns it into an uncaught exception and kills the engine.
    child.once('error', error => {
      finish({ opened: false, path: directory, message: error.message })
    })
    child.once('spawn', () => {
      child.unref()
      finish({ opened: true, path: directory })
    })
  })
}

/**
 * Try the platform file-manager commands in order. The returned promise only
 * reports that a launcher started; a launcher that later fails (for example no
 * desktop session under xdg-open) is reported through the same error listener
 * without taking the host process down.
 */
export async function openFolderInFileManager(
  directory: string,
  options: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {},
): Promise<OpenFolderResult> {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  for (const launcher of launchers(platform, env)) {
    const executable = await resolveExecutable(launcher.file, env)
    if (executable !== undefined) return await launch(executable, launcher, directory)
  }
  return {
    opened: false,
    path: directory,
    message: 'No system file manager is available in this environment.',
  }
}
