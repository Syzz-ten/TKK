import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'

import { getBrowserExecutablePath, getSessionProfilePath } from '@/lib/browser/paths'
import type { SessionProfile } from '@/lib/types'
import type { RemoteBrowserDebugFileState } from '@/lib/browser/attach-diagnostics'

export function getSessionDebugPort(sessionId: string) {
  const normalized = sessionId.replace(/[^a-fA-F0-9]/g, '').slice(0, 8)
  const seed = normalized ? Number.parseInt(normalized, 16) : 0
  return 43000 + (seed % 10000)
}

export function getDevToolsActivePortPath(profilePath: string) {
  return join(profilePath, 'DevToolsActivePort')
}

export function inspectSessionDebugPortFile(profilePath: string): {
  fileState: RemoteBrowserDebugFileState
  port: number | null
} {
  const devToolsActivePortPath = getDevToolsActivePortPath(profilePath)
  if (!existsSync(devToolsActivePortPath)) {
    return {
      fileState: 'missing',
      port: null,
    }
  }

  try {
    const content = readFileSync(devToolsActivePortPath, 'utf8').trim()
    const [portLine] = content.split(/\r?\n/)
    const parsedPort = Number.parseInt(portLine ?? '', 10)
    if (Number.isFinite(parsedPort)) {
      return {
        fileState: 'present',
        port: parsedPort,
      }
    }
  } catch {
    // fall through to invalid state
  }

  return {
    fileState: 'invalid',
    port: null,
  }
}

export function readSessionDebugPortFromProfile(profilePath: string) {
  return inspectSessionDebugPortFile(profilePath).port
}

export function clearSessionDebugPortFile(profilePath: string) {
  const devToolsActivePortPath = getDevToolsActivePortPath(profilePath)
  if (!existsSync(devToolsActivePortPath)) {
    return
  }

  try {
    rmSync(devToolsActivePortPath, { force: true })
  } catch {
    // Best effort cleanup only.
  }
}

export function buildManualBrowserLaunchArgs(
  profilePath: string,
  initialUrl: string,
  remoteDebuggingPort: number,
) {
  return [
    `--user-data-dir=${profilePath}`,
    '--profile-directory=Default',
    `--remote-debugging-port=${remoteDebuggingPort}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--new-window',
    initialUrl,
  ]
}

function initializeBrowserProfileMetadata(profilePath: string, sessionProfile: SessionProfile) {
  mkdirSync(profilePath, { recursive: true })
  mkdirSync(join(profilePath, 'Default'), { recursive: true })

  const localStatePath = join(profilePath, 'Local State')
  let localState: Record<string, unknown> = {}

  if (existsSync(localStatePath)) {
    try {
      localState = JSON.parse(readFileSync(localStatePath, 'utf8')) as Record<string, unknown>
    } catch {
      localState = {}
    }
  }

  const profileState =
    typeof localState.profile === 'object' && localState.profile !== null
      ? (localState.profile as Record<string, unknown>)
      : {}

  const infoCache =
    typeof profileState.info_cache === 'object' && profileState.info_cache !== null
      ? (profileState.info_cache as Record<string, unknown>)
      : {}

  const defaultProfile =
    typeof infoCache.Default === 'object' && infoCache.Default !== null
      ? (infoCache.Default as Record<string, unknown>)
      : {}

  infoCache.Default = {
    ...defaultProfile,
    name: sessionProfile.name,
    shortcut_name: sessionProfile.name,
    gaia_name: '',
    user_name: '',
    is_consented_primary_account: false,
    is_using_default_name: false,
  }

  localState.profile = {
    ...profileState,
    last_used: 'Default',
    info_cache: infoCache,
  }

  writeFileSync(localStatePath, JSON.stringify(localState, null, 2), 'utf8')
}

export function launchManualSessionBrowser(options: {
  sessionProfile: SessionProfile
  initialUrl: string
}) {
  const executablePath = getBrowserExecutablePath(options.sessionProfile.browserEngine)
  if (!executablePath) {
    throw new Error(
      `No browser executable found for engine "${options.sessionProfile.browserEngine}". Configure the relevant PLAYWRIGHT_*_EXECUTABLE env var or install the matching browser.`,
    )
  }

  const profilePath = getSessionProfilePath(options.sessionProfile.profileDirName)
  initializeBrowserProfileMetadata(profilePath, options.sessionProfile)
  clearSessionDebugPortFile(profilePath)
  const remoteDebuggingPort = getSessionDebugPort(options.sessionProfile.id)
  const args = buildManualBrowserLaunchArgs(profilePath, options.initialUrl, remoteDebuggingPort)
  const child = spawn(executablePath, args, {
    cwd: process.cwd(),
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  })

  child.unref()

  return {
    executablePath,
    profilePath,
    remoteDebuggingPort,
    browserPid: child.pid ?? null,
    launchedAt: Date.now(),
    args,
  }
}
