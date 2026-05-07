import { request as httpRequest } from 'node:http'
import { spawnSync } from 'node:child_process'

import { chromium, type BrowserContext, type Page } from 'playwright-core'

import {
  BrowserAttachTimeoutError,
  type RemoteBrowserEndpointSource,
  type RemoteBrowserOwnershipEvidence,
  type RemoteBrowserAttachDiagnostics,
} from '@/lib/browser/attach-diagnostics'
import { getBrowserExecutablePath, getSessionProfilePath } from '@/lib/browser/paths'
import {
  getSessionDebugPort,
  inspectSessionDebugPortFile,
  launchManualSessionBrowser,
} from '@/lib/browser/manual-launch'
import type { SessionProfile } from '@/lib/types'

export function resolveBrowserLaunchTarget(engine: SessionProfile['browserEngine']) {
  if (engine === 'chrome') {
    return {
      channel: 'chrome' as const,
      executablePath: null,
    }
  }

  if (engine === 'msedge') {
    return {
      channel: 'msedge' as const,
      executablePath: null,
    }
  }

  return {
    channel: null,
    executablePath: getBrowserExecutablePath(engine),
  }
}

function isBlankBrowserPage(url: string) {
  return !url || url === 'about:blank' || url.startsWith('chrome://newtab') || url.startsWith('edge://newtab')
}

function isIgnorableBrowserPage(url: string) {
  if (!url) {
    return true
  }

  return (
    isBlankBrowserPage(url) ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge-extension://') ||
    url.startsWith('devtools://') ||
    url.startsWith('chrome://') ||
    url.startsWith('edge://')
  )
}

export type BrowserPageOwnershipCode =
  | 'owned'
  | 'no_pages_available'
  | 'multiple_candidate_pages'
  | 'active_page_missing'
  | 'active_page_ambiguous'

export interface BrowserPageOwnershipState {
  ok: boolean
  code: BrowserPageOwnershipCode
  ownedPageIndex: number | null
  candidatePageIndexes: number[]
  pageUrls: string[]
  message: string
}

export class BrowserPageOwnershipError extends Error {
  readonly ownership: BrowserPageOwnershipState

  constructor(ownership: BrowserPageOwnershipState) {
    super(ownership.message)
    this.name = 'BrowserPageOwnershipError'
    this.ownership = ownership
  }
}

export function classifyContextPageOwnership(input: {
  pageUrls: string[]
  activePageIndex: number | null
}): BrowserPageOwnershipState {
  const { pageUrls, activePageIndex } = input

  if (pageUrls.length === 0) {
    return {
      ok: false,
      code: 'no_pages_available',
      ownedPageIndex: null,
      candidatePageIndexes: [],
      pageUrls,
      message: 'The attached browser context did not expose any usable pages yet.',
    }
  }

  const candidatePageIndexes = pageUrls
    .map((url, index) => ({ url, index }))
    .filter(({ url }) => !isIgnorableBrowserPage(url))
    .map(({ index }) => index)

  if (candidatePageIndexes.length === 0) {
    if (pageUrls.length === 1) {
      return {
        ok: true,
        code: 'owned',
        ownedPageIndex: 0,
        candidatePageIndexes: [0],
        pageUrls,
        message: 'The browser context only exposed a single blank page, so it is treated as the owned page.',
      }
    }

    return {
      ok: false,
      code: 'active_page_ambiguous',
      ownedPageIndex: null,
      candidatePageIndexes: [],
      pageUrls,
      message: 'Multiple browser pages are open, but none can be safely identified as the single owned TikTok page for this run.',
    }
  }

  if (candidatePageIndexes.length > 1) {
    return {
      ok: false,
      code: 'multiple_candidate_pages',
      ownedPageIndex: null,
      candidatePageIndexes,
      pageUrls,
      message: 'Multiple candidate browser pages are open in the same session context, so ownership is ambiguous and the run must block.',
    }
  }

  const ownedPageIndex = candidatePageIndexes[0]
  if (activePageIndex != null && activePageIndex !== ownedPageIndex) {
    return {
      ok: false,
      code: activePageIndex === -1 ? 'active_page_missing' : 'active_page_ambiguous',
      ownedPageIndex: null,
      candidatePageIndexes,
      pageUrls,
      message:
        activePageIndex === -1
          ? 'The previously owned page is no longer present in the browser context.'
          : 'The active page no longer matches the single owned candidate page for this run.',
    }
  }

  return {
    ok: true,
    code: 'owned',
    ownedPageIndex,
    candidatePageIndexes,
    pageUrls,
    message: 'A single owned browser page was identified for this run.',
  }
}

export function inspectContextPageOwnership(context: BrowserContext, activePage: Page | null = null) {
  const openPages = context.pages().filter((page) => !page.isClosed())
  const activePageIndex = activePage ? openPages.findIndex((page) => page === activePage) : null
  const pageUrls = openPages.map((page) => page.url())
  const ownership = classifyContextPageOwnership({
    pageUrls,
    activePageIndex,
  })

  return {
    ...ownership,
    openPages,
  }
}

async function connectToRemoteBrowserAtPort(options: {
  sessionProfile: SessionProfile
  initialUrl: string
  remoteDebuggingPort: number
  cdpEndpointUrl?: string | null
  forceNavigateToInitialUrl?: boolean
  attachSource: RemoteBrowserEndpointSource
  ownershipEvidence: RemoteBrowserOwnershipEvidence
}): Promise<{
  context: BrowserContext
  page: Page
  remoteDebuggingPort: number
  attachSource: RemoteBrowserEndpointSource
  ownershipEvidence: RemoteBrowserOwnershipEvidence
}> {
  const browser = await chromium.connectOverCDP(options.cdpEndpointUrl ?? `http://127.0.0.1:${options.remoteDebuggingPort}`)
  const context = browser.contexts()[0]

  if (!context) {
    throw new Error(`No browser context was exposed over CDP on port ${options.remoteDebuggingPort}.`)
  }

  let ownership = inspectContextPageOwnership(context)
  const waitStartedAt = Date.now()

  while (!ownership.ok && ownership.code === 'no_pages_available' && Date.now() - waitStartedAt < 4000) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    ownership = inspectContextPageOwnership(context)
  }

  if (!ownership.ok || ownership.ownedPageIndex == null) {
    throw new BrowserPageOwnershipError(ownership)
  }

  const page = ownership.openPages[ownership.ownedPageIndex]
  const shouldForceNavigate =
    options.forceNavigateToInitialUrl ||
    isBlankBrowserPage(page.url()) ||
    !page.url().startsWith('https://www.tiktok.com/') ||
    (options.initialUrl.startsWith('https://www.tiktok.com/search') && !page.url().startsWith(options.initialUrl)) ||
    (options.initialUrl.includes('/video/') && !page.url().includes('/video/'))

  if (shouldForceNavigate) {
    await page.goto(options.initialUrl, { waitUntil: 'domcontentloaded' })
  }

  return {
    context,
    page,
    remoteDebuggingPort: options.remoteDebuggingPort,
    attachSource: options.attachSource,
    ownershipEvidence: options.ownershipEvidence,
  }
}

export type RemoteDebugEndpointProbe = {
  httpReachable: boolean
  jsonValid: boolean
  webSocketDebuggerUrl: string | null
  endpointLooksLikeDevTools: boolean
  error: string | null
}

function parseFirstInteger(value: string) {
  const match = value.match(/\d+/)
  if (!match) {
    return null
  }

  const parsed = Number.parseInt(match[0], 10)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeCommandLineForComparison(value: string) {
  return value.replace(/\\/g, '/').replace(/["']/g, '').toLowerCase()
}

function commandLineHasRemoteDebuggingPort(commandLine: string, port: number) {
  const normalized = normalizeCommandLineForComparison(commandLine)
  return (
    normalized.includes(`--remote-debugging-port=${port}`) ||
    normalized.includes(`--remote-debugging-port ${port}`)
  )
}

export function commandLineProvesRemoteBrowserOwnership(input: {
  commandLine: string | null
  profilePath: string
  remoteDebuggingPort: number
}) {
  if (!input.commandLine?.trim()) {
    return false
  }

  const normalizedCommandLine = normalizeCommandLineForComparison(input.commandLine)
  const normalizedProfilePath = normalizeCommandLineForComparison(input.profilePath)

  return (
    normalizedCommandLine.includes(normalizedProfilePath) &&
    commandLineHasRemoteDebuggingPort(input.commandLine, input.remoteDebuggingPort)
  )
}

export function getProcessCommandLine(processId: number | null) {
  if (!processId || !Number.isFinite(processId) || processId <= 0) {
    return null
  }

  if (process.platform === 'win32') {
    const pwsh = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "ProcessId=${processId}" | Select-Object -ExpandProperty CommandLine`,
      ],
      { encoding: 'utf8', timeout: 5000, windowsHide: true },
    )
    const cimCommandLine = `${pwsh.stdout ?? ''}`.trim()
    if (cimCommandLine) {
      return cimCommandLine
    }

    const wmic = spawnSync(
      'wmic.exe',
      ['process', 'where', `ProcessId=${processId}`, 'get', 'CommandLine', '/value'],
      { encoding: 'utf8', timeout: 5000, windowsHide: true },
    )
    const wmicCommandLine = `${wmic.stdout ?? ''}`
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.toLowerCase().startsWith('commandline='))
      ?.replace(/^CommandLine=/i, '')
      .trim()

    return wmicCommandLine || null
  }

  const ps = spawnSync('ps', ['-p', String(processId), '-o', 'args='], {
    encoding: 'utf8',
    timeout: 1500,
    windowsHide: true,
  })
  const commandLine = `${ps.stdout ?? ''}`.trim()
  return commandLine || null
}

export function getListeningProcessIdForTcpPort(port: number) {
  if (!Number.isFinite(port) || port <= 0) {
    return null
  }

  if (process.platform === 'win32') {
    const pwsh = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Get-NetTCPConnection -LocalPort ${port} -State Listen | Select-Object -ExpandProperty OwningProcess`,
      ],
      { encoding: 'utf8', timeout: 1500, windowsHide: true },
    )
    const pwshPid = parseFirstInteger(`${pwsh.stdout ?? ''}`.trim())
    if (pwshPid != null) {
      return pwshPid
    }

    const netstat = spawnSync('netstat.exe', ['-ano', '-p', 'tcp'], {
      encoding: 'utf8',
      timeout: 1500,
      windowsHide: true,
    })
    if ((netstat.stdout ?? '').trim()) {
      const lines = String(netstat.stdout)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
      const match = lines.find((line) => line.includes(`127.0.0.1:${port}`) && /\bLISTENING\b/i.test(line))
      if (match) {
        const pid = parseFirstInteger(match.split(/\s+/).at(-1) ?? '')
        if (pid != null) {
          return pid
        }
      }
    }

    return null
  }

  const lsof = spawnSync('lsof', ['-n', '-P', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], {
    encoding: 'utf8',
    timeout: 1500,
    windowsHide: true,
  })
  return parseFirstInteger(`${lsof.stdout ?? ''}`.trim())
}

export async function probeRemoteDebuggingEndpoint(port: number, timeoutMs = 500) {
  return new Promise<RemoteDebugEndpointProbe>((resolve) => {
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path: '/json/version',
        method: 'GET',
        timeout: timeoutMs,
      },
      (response) => {
        let responseBody = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => {
          responseBody += chunk
        })
        response.on('end', () => {
          const statusCode = response.statusCode ?? 500
          if (statusCode < 200 || statusCode >= 400) {
            resolve({
              httpReachable: true,
              jsonValid: false,
              webSocketDebuggerUrl: null,
              endpointLooksLikeDevTools: false,
              error: `endpoint returned HTTP ${statusCode}`,
            })
            return
          }

          try {
            const parsed = JSON.parse(responseBody) as { webSocketDebuggerUrl?: unknown }
            const webSocketDebuggerUrl =
              typeof parsed.webSocketDebuggerUrl === 'string' && parsed.webSocketDebuggerUrl.trim().length > 0
                ? parsed.webSocketDebuggerUrl
                : null
            resolve({
              httpReachable: true,
              jsonValid: true,
              webSocketDebuggerUrl,
              endpointLooksLikeDevTools: Boolean(webSocketDebuggerUrl),
              error: webSocketDebuggerUrl ? null : 'webSocketDebuggerUrl missing from /json/version',
            })
          } catch (error) {
            resolve({
              httpReachable: true,
              jsonValid: false,
              webSocketDebuggerUrl: null,
              endpointLooksLikeDevTools: false,
              error: error instanceof Error ? error.message : 'failed to parse /json/version JSON',
            })
          }
        })
      },
    )

    request.once('timeout', () => {
      request.destroy(new Error(`endpoint probe timed out after ${timeoutMs}ms`))
    })

    request.once('error', (error) => {
      resolve({
        httpReachable: false,
        jsonValid: false,
        webSocketDebuggerUrl: null,
        endpointLooksLikeDevTools: false,
        error: error instanceof Error ? error.message : 'endpoint probe failed',
      })
    })

    request.end()
  })
}

function isProcessAlive(pid: number | null) {
  if (!pid) {
    return null
  }

  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function buildCandidatePorts(sessionId: string, profilePath: string) {
  const devToolsObservation = inspectSessionDebugPortFile(profilePath)
  const candidatePorts: Array<{
    port: number
    source: RemoteBrowserEndpointSource
    ownershipEvidence: RemoteBrowserOwnershipEvidence
  }> = []

  if (devToolsObservation.fileState === 'present' && Number.isFinite(devToolsObservation.port)) {
    candidatePorts.push({
      port: devToolsObservation.port as number,
      source: 'devtools_active_port_file',
      ownershipEvidence: 'devtools_active_port_file',
    })
  } else {
    const expectedPort = getSessionDebugPort(sessionId)
    if (Number.isFinite(expectedPort)) {
      candidatePorts.push({
        port: expectedPort,
        source: 'fixed_expected_port',
        ownershipEvidence: 'none',
      })
    }
  }

  return {
    candidatePorts,
    devToolsObservation,
  }
}

type WaitForAttachDeps = {
  sleep(ms: number): Promise<void>
  now(): number
  inspectDebugPort(profilePath: string, sessionId: string): {
    candidatePorts: Array<{
      port: number
      source: RemoteBrowserEndpointSource
      ownershipEvidence: RemoteBrowserOwnershipEvidence
    }>
    devToolsObservation: ReturnType<typeof inspectSessionDebugPortFile>
  }
  probeRemoteDebuggingEndpoint(port: number): Promise<RemoteDebugEndpointProbe>
  getListeningProcessIdForTcpPort(port: number): number | null
  getProcessCommandLine?(processId: number | null): string | null
  connectToRemoteBrowserAtPort(options: {
    sessionProfile: SessionProfile
    initialUrl: string
    remoteDebuggingPort: number
    cdpEndpointUrl?: string | null
    forceNavigateToInitialUrl?: boolean
    attachSource: RemoteBrowserEndpointSource
    ownershipEvidence: RemoteBrowserOwnershipEvidence
  }): Promise<{
    context: BrowserContext
    page: Page
    remoteDebuggingPort: number
    attachSource: RemoteBrowserEndpointSource
    ownershipEvidence: RemoteBrowserOwnershipEvidence
  }>
  isProcessAlive(pid: number | null): boolean | null
}

const defaultWaitForAttachDeps: WaitForAttachDeps = {
  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
  },
  now() {
    return Date.now()
  },
  inspectDebugPort(profilePath, sessionId) {
    return buildCandidatePorts(sessionId, profilePath)
  },
  probeRemoteDebuggingEndpoint,
  getListeningProcessIdForTcpPort,
  getProcessCommandLine,
  connectToRemoteBrowserAtPort,
  isProcessAlive,
}

export async function waitForRemoteBrowserAttach(
  options: {
    sessionProfile: SessionProfile
    initialUrl: string
    forceNavigateToInitialUrl?: boolean
    launchedBrowserPid?: number | null
    maxAttempts?: number
    pollIntervalMs?: number
  },
  deps: WaitForAttachDeps = defaultWaitForAttachDeps,
): Promise<{
  context: BrowserContext
  page: Page
  remoteDebuggingPort: number
  attachSource: RemoteBrowserEndpointSource
  ownershipEvidence: RemoteBrowserOwnershipEvidence
}> {
  const profilePath = getSessionProfilePath(options.sessionProfile.profileDirName)
  const expectedPort = getSessionDebugPort(options.sessionProfile.id)
  const startedAt = deps.now()
  const diagnostics: RemoteBrowserAttachDiagnostics = {
    sessionId: options.sessionProfile.id,
    profilePath,
    expectedPort,
    candidatePorts: [],
    attempts: 0,
    attachAttempts: 0,
    elapsedMs: 0,
    devToolsFileState: 'missing',
    observedDevToolsPort: null,
    lastProbePort: null,
    lastProbeSource: null,
    lastProbeHttpReachable: false,
    lastProbeJsonValid: false,
    lastProbeWebSocketDebuggerUrl: null,
    lastProbeEndpointLooksLikeDevTools: false,
    lastProbeOwnershipEvidence: 'none',
    lastProbeOwningProcessId: null,
    lastProbeError: null,
    lastAttachPort: null,
    lastAttachError: null,
    launchedBrowserPid: options.launchedBrowserPid ?? null,
    launchedBrowserAlive: options.launchedBrowserPid ? deps.isProcessAlive(options.launchedBrowserPid) : null,
  }

  const maxAttempts = options.maxAttempts ?? 40
  const pollIntervalMs = options.pollIntervalMs ?? 750
  const earlyExitAttachlessAttemptThreshold = 3

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    diagnostics.attempts = attempt + 1
    diagnostics.elapsedMs = deps.now() - startedAt
    diagnostics.launchedBrowserAlive = options.launchedBrowserPid ? deps.isProcessAlive(options.launchedBrowserPid) : null

    const { candidatePorts, devToolsObservation } = deps.inspectDebugPort(profilePath, options.sessionProfile.id)
    diagnostics.candidatePorts = candidatePorts.map((candidate) => candidate.port)
    diagnostics.devToolsFileState = devToolsObservation.fileState
    diagnostics.observedDevToolsPort = devToolsObservation.port

    for (const candidate of candidatePorts) {
      let resolvedOwnershipEvidence = candidate.ownershipEvidence
      let owningProcessId: number | null = null
      diagnostics.lastProbePort = candidate.port
      diagnostics.lastProbeSource = candidate.source
      const probeResult = await deps.probeRemoteDebuggingEndpoint(candidate.port)
      diagnostics.lastProbeHttpReachable = probeResult.httpReachable
      diagnostics.lastProbeJsonValid = probeResult.jsonValid
      diagnostics.lastProbeWebSocketDebuggerUrl = probeResult.webSocketDebuggerUrl
      diagnostics.lastProbeEndpointLooksLikeDevTools = probeResult.endpointLooksLikeDevTools
      diagnostics.lastProbeError = probeResult.error

      if (!probeResult.httpReachable) {
        diagnostics.lastProbeOwnershipEvidence = resolvedOwnershipEvidence
        diagnostics.lastProbeOwningProcessId = null
        continue
      }

      if (!probeResult.jsonValid) {
        diagnostics.lastProbeOwnershipEvidence = resolvedOwnershipEvidence
        diagnostics.lastProbeOwningProcessId = null
        continue
      }

      if (!probeResult.webSocketDebuggerUrl) {
        diagnostics.lastProbeOwnershipEvidence = resolvedOwnershipEvidence
        diagnostics.lastProbeOwningProcessId = null
        continue
      }

      if (resolvedOwnershipEvidence === 'none') {
        owningProcessId = deps.getListeningProcessIdForTcpPort(candidate.port)
        diagnostics.lastProbeOwningProcessId = owningProcessId
        if (options.launchedBrowserPid && owningProcessId === options.launchedBrowserPid) {
          resolvedOwnershipEvidence = 'listener_process'
        } else if (
          commandLineProvesRemoteBrowserOwnership({
            commandLine: deps.getProcessCommandLine?.(owningProcessId) ?? null,
            profilePath,
            remoteDebuggingPort: candidate.port,
          })
        ) {
          resolvedOwnershipEvidence = 'process_command_line'
        }
      } else {
        diagnostics.lastProbeOwningProcessId = options.launchedBrowserPid ?? null
      }

      diagnostics.lastProbeOwnershipEvidence = resolvedOwnershipEvidence

      if (resolvedOwnershipEvidence === 'none') {
        continue
      }

      diagnostics.attachAttempts += 1
      diagnostics.lastAttachPort = candidate.port

      try {
        return await deps.connectToRemoteBrowserAtPort({
          sessionProfile: options.sessionProfile,
          initialUrl: options.initialUrl,
          remoteDebuggingPort: candidate.port,
          cdpEndpointUrl: probeResult.webSocketDebuggerUrl,
          forceNavigateToInitialUrl: options.forceNavigateToInitialUrl,
          attachSource: candidate.source,
          ownershipEvidence: resolvedOwnershipEvidence,
        })
      } catch (error) {
        diagnostics.lastAttachError = error instanceof Error ? error.message : 'Unknown CDP attach failure.'
      }
    }

    const exitedBeforeDebugEndpoint =
      options.launchedBrowserPid &&
      diagnostics.launchedBrowserAlive === false &&
      diagnostics.devToolsFileState === 'missing' &&
      diagnostics.attachAttempts === 0

    if (exitedBeforeDebugEndpoint && diagnostics.attempts >= earlyExitAttachlessAttemptThreshold) {
      break
    }

    if (attempt < maxAttempts - 1) {
      await deps.sleep(pollIntervalMs)
    }
  }

  diagnostics.elapsedMs = deps.now() - startedAt
  diagnostics.launchedBrowserAlive = options.launchedBrowserPid ? deps.isProcessAlive(options.launchedBrowserPid) : null
  throw new BrowserAttachTimeoutError(diagnostics)
}

export async function launchSessionBrowser(options: {
  sessionProfile: SessionProfile
  initialUrl: string
  forceNavigateToInitialUrl?: boolean
}) {
  try {
    const attached = await waitForRemoteBrowserAttach(
      {
        sessionProfile: options.sessionProfile,
        initialUrl: options.initialUrl,
        forceNavigateToInitialUrl: options.forceNavigateToInitialUrl,
        maxAttempts: 1,
        pollIntervalMs: 1,
      },
      {
        ...defaultWaitForAttachDeps,
        sleep: defaultWaitForAttachDeps.sleep,
      },
    )

    return {
      context: attached.context,
      page: attached.page,
      executablePath: null,
      channel: options.sessionProfile.browserEngine === 'chromium' ? null : options.sessionProfile.browserEngine,
      launchMode: 'attached' as const,
      remoteDebuggingPort: attached.remoteDebuggingPort,
      attachSource: attached.attachSource,
      ownershipEvidence: attached.ownershipEvidence,
    }
  } catch (error) {
    if (error instanceof BrowserPageOwnershipError) {
      throw error
    }

    if (error instanceof BrowserAttachTimeoutError && error.code !== 'debug_port_file_missing') {
      throw error
    }

    // Launch a normal browser window and then wait for its remote debugging endpoint to become attachable.
  }

  const manualLaunch = launchManualSessionBrowser({
    sessionProfile: options.sessionProfile,
    initialUrl: options.initialUrl,
  })

  const spawned = await waitForRemoteBrowserAttach({
    sessionProfile: options.sessionProfile,
    initialUrl: options.initialUrl,
    forceNavigateToInitialUrl: options.forceNavigateToInitialUrl,
    launchedBrowserPid: manualLaunch.browserPid,
  })

  return {
    context: spawned.context,
    page: spawned.page,
    executablePath: getBrowserExecutablePath(options.sessionProfile.browserEngine),
    channel: options.sessionProfile.browserEngine === 'chromium' ? null : options.sessionProfile.browserEngine,
    launchMode: 'spawned' as const,
    remoteDebuggingPort: spawned.remoteDebuggingPort,
    attachSource: spawned.attachSource,
    ownershipEvidence: spawned.ownershipEvidence,
  }
}
