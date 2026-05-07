import test from 'node:test'
import assert from 'node:assert/strict'

import { BrowserAttachTimeoutError } from '../src/lib/browser/attach-diagnostics'
import { getSessionProfilePath } from '../src/lib/browser/paths'
import {
  classifyContextPageOwnership,
  commandLineProvesRemoteBrowserOwnership,
  waitForRemoteBrowserAttach,
} from '../src/lib/browser/launch'
import { getSessionDebugPort } from '../src/lib/browser/manual-launch'
import type { SessionProfile } from '../src/lib/types'

const sessionProfile: SessionProfile = {
  id: 'sample-attach-session',
  name: 'Attach Test Session',
  platformUsername: 'attach-test',
  browserEngine: 'chrome',
  profileDirName: 'attach-test-profile',
  notes: null,
  isActive: true,
  loginState: 'checking',
  loginStateDetail: 'unknown',
  loginStateMessage: null,
  loginStateCheckedAt: null,
  createdAt: '2026-04-21T00:00:00.000Z',
  updatedAt: '2026-04-21T00:00:00.000Z',
}

test('waitForRemoteBrowserAttach keeps polling until DevToolsActivePort appears and the endpoint becomes reachable', async () => {
  let attachPort: number | null = null
  let attachSource: string | null = null
  let attempts = 0
  const expectedPort = getSessionDebugPort(sessionProfile.id)

  const result = await waitForRemoteBrowserAttach(
    {
      sessionProfile,
      initialUrl: 'https://www.tiktok.com/search?q=pregnancy',
      launchedBrowserPid: 20001,
      maxAttempts: 4,
      pollIntervalMs: 1,
    },
    {
      now: (() => {
        let current = 0
        return () => (current += 10)
      })(),
      sleep: async () => {
        attempts += 1
      },
      inspectDebugPort: () => ({
        candidatePorts:
          attempts < 2
            ? [
                {
                  port: expectedPort,
                  source: 'fixed_expected_port' as const,
                  ownershipEvidence: 'none' as const,
                },
              ]
            : [
                {
                  port: 45001,
                  source: 'devtools_active_port_file' as const,
                  ownershipEvidence: 'devtools_active_port_file' as const,
                },
                {
                  port: expectedPort,
                  source: 'fixed_expected_port' as const,
                  ownershipEvidence: 'none' as const,
                },
              ],
        devToolsObservation:
          attempts < 2
            ? { fileState: 'missing' as const, port: null }
            : { fileState: 'present' as const, port: 45001 },
      }),
      isProcessAlive: () => true,
      probeRemoteDebuggingEndpoint: async (port) => {
        if (attempts < 2) {
          return {
            httpReachable: false,
            jsonValid: false,
            webSocketDebuggerUrl: null,
            endpointLooksLikeDevTools: false,
            error: `port ${port} not ready yet`,
          }
        }

        return {
          httpReachable: true,
          jsonValid: true,
          webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/attached`,
          endpointLooksLikeDevTools: true,
          error: null,
        }
      },
      getListeningProcessIdForTcpPort: () => null,
      connectToRemoteBrowserAtPort: async ({ remoteDebuggingPort, attachSource: source }) => {
        attachPort = remoteDebuggingPort
        attachSource = source
        return {
          context: { pages: () => [], newPage: async () => ({}) } as never,
          page: {} as never,
          remoteDebuggingPort,
          attachSource: source,
          ownershipEvidence: 'devtools_active_port_file',
        }
      },
    },
  )

  assert.equal(result.remoteDebuggingPort, attachPort)
  assert.equal(attachPort, 45001)
  assert.equal(attachSource, 'devtools_active_port_file')
})

test('waitForRemoteBrowserAttach reports a delayed-file timeout as a typed attach failure', async () => {
  await assert.rejects(
    waitForRemoteBrowserAttach(
      {
        sessionProfile,
        initialUrl: 'https://www.tiktok.com/',
        launchedBrowserPid: 20002,
        maxAttempts: 3,
        pollIntervalMs: 1,
      },
      {
        now: (() => {
          let current = 0
          return () => (current += 25)
        })(),
        sleep: async () => {},
        inspectDebugPort: () => ({
          candidatePorts: [
            {
              port: getSessionDebugPort(sessionProfile.id),
              source: 'fixed_expected_port' as const,
              ownershipEvidence: 'none' as const,
            },
          ],
          devToolsObservation: { fileState: 'missing' as const, port: null },
        }),
        isProcessAlive: () => true,
        probeRemoteDebuggingEndpoint: async () => ({
          httpReachable: false,
          jsonValid: false,
          webSocketDebuggerUrl: null,
          endpointLooksLikeDevTools: false,
          error: 'connect ECONNREFUSED',
        }),
        getListeningProcessIdForTcpPort: () => null,
        connectToRemoteBrowserAtPort: async () => {
          throw new Error('should not try attach when endpoint probe fails')
        },
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof BrowserAttachTimeoutError)
      assert.equal(error.code, 'debug_port_file_missing')
      assert.match(error.message, /DevToolsActivePort/i)
      return true
    },
  )
})

test('waitForRemoteBrowserAttach rejects a fixed-port endpoint that looks valid but has no ownership evidence', async () => {
  await assert.rejects(
    waitForRemoteBrowserAttach(
      {
        sessionProfile,
        initialUrl: 'https://www.tiktok.com/search?q=pregnancy',
        launchedBrowserPid: 20005,
        maxAttempts: 2,
        pollIntervalMs: 1,
      },
      {
        now: (() => {
          let current = 0
          return () => (current += 30)
        })(),
        sleep: async () => {},
        inspectDebugPort: () => ({
          candidatePorts: [
            {
              port: getSessionDebugPort(sessionProfile.id),
              source: 'fixed_expected_port' as const,
              ownershipEvidence: 'none' as const,
            },
          ],
          devToolsObservation: { fileState: 'missing' as const, port: null },
        }),
        isProcessAlive: () => true,
        probeRemoteDebuggingEndpoint: async () => ({
          httpReachable: true,
          jsonValid: true,
          webSocketDebuggerUrl: 'ws://127.0.0.1:43001/devtools/browser/abc',
          endpointLooksLikeDevTools: true,
          error: null,
        }),
        getListeningProcessIdForTcpPort: () => 99999,
        connectToRemoteBrowserAtPort: async () => {
          throw new Error('should not attempt attach without ownership evidence')
        },
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof BrowserAttachTimeoutError)
      assert.equal(error.code, 'endpoint_conflicts_with_existing_instance')
      assert.equal(error.diagnostics.attachAttempts, 0)
      return true
    },
  )
})

test('waitForRemoteBrowserAttach rejects an HTTP endpoint that is not valid DevTools JSON', async () => {
  await assert.rejects(
    waitForRemoteBrowserAttach(
      {
        sessionProfile,
        initialUrl: 'https://www.tiktok.com/search?q=pregnancy',
        launchedBrowserPid: 20006,
        maxAttempts: 2,
        pollIntervalMs: 1,
      },
      {
        now: (() => {
          let current = 0
          return () => (current += 35)
        })(),
        sleep: async () => {},
        inspectDebugPort: () => ({
          candidatePorts: [
            {
              port: getSessionDebugPort(sessionProfile.id),
              source: 'fixed_expected_port' as const,
              ownershipEvidence: 'none' as const,
            },
          ],
          devToolsObservation: { fileState: 'missing' as const, port: null },
        }),
        isProcessAlive: () => true,
        probeRemoteDebuggingEndpoint: async () => ({
          httpReachable: true,
          jsonValid: false,
          webSocketDebuggerUrl: null,
          endpointLooksLikeDevTools: false,
          error: 'Unexpected token < in JSON',
        }),
        getListeningProcessIdForTcpPort: () => null,
        connectToRemoteBrowserAtPort: async () => {
          throw new Error('should not attempt attach when JSON is invalid')
        },
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof BrowserAttachTimeoutError)
      assert.equal(error.code, 'endpoint_not_devtools_json')
      return true
    },
  )
})

test('waitForRemoteBrowserAttach rejects a JSON endpoint without webSocketDebuggerUrl', async () => {
  await assert.rejects(
    waitForRemoteBrowserAttach(
      {
        sessionProfile,
        initialUrl: 'https://www.tiktok.com/search?q=pregnancy',
        launchedBrowserPid: 20007,
        maxAttempts: 2,
        pollIntervalMs: 1,
      },
      {
        now: (() => {
          let current = 0
          return () => (current += 35)
        })(),
        sleep: async () => {},
        inspectDebugPort: () => ({
          candidatePorts: [
            {
              port: getSessionDebugPort(sessionProfile.id),
              source: 'fixed_expected_port' as const,
              ownershipEvidence: 'none' as const,
            },
          ],
          devToolsObservation: { fileState: 'missing' as const, port: null },
        }),
        isProcessAlive: () => true,
        probeRemoteDebuggingEndpoint: async () => ({
          httpReachable: true,
          jsonValid: true,
          webSocketDebuggerUrl: null,
          endpointLooksLikeDevTools: false,
          error: 'webSocketDebuggerUrl missing from /json/version',
        }),
        getListeningProcessIdForTcpPort: () => null,
        connectToRemoteBrowserAtPort: async () => {
          throw new Error('should not attempt attach when websocket URL is missing')
        },
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof BrowserAttachTimeoutError)
      assert.equal(error.code, 'endpoint_missing_websocket_url')
      return true
    },
  )
})

test('waitForRemoteBrowserAttach distinguishes a CDP attach failure from a missing endpoint', async () => {
  await assert.rejects(
    waitForRemoteBrowserAttach(
      {
        sessionProfile,
        initialUrl: 'https://www.tiktok.com/',
        launchedBrowserPid: 20003,
        maxAttempts: 2,
        pollIntervalMs: 1,
      },
      {
        now: (() => {
          let current = 0
          return () => (current += 40)
        })(),
        sleep: async () => {},
        inspectDebugPort: () => ({
          candidatePorts: [
            {
              port: 45002,
              source: 'devtools_active_port_file' as const,
              ownershipEvidence: 'devtools_active_port_file' as const,
            },
          ],
          devToolsObservation: { fileState: 'present' as const, port: 45002 },
        }),
        isProcessAlive: () => true,
        probeRemoteDebuggingEndpoint: async () => ({
          httpReachable: true,
          jsonValid: true,
          webSocketDebuggerUrl: 'ws://127.0.0.1:45002/devtools/browser/abc',
          endpointLooksLikeDevTools: true,
          error: null,
        }),
        getListeningProcessIdForTcpPort: () => 20003,
        connectToRemoteBrowserAtPort: async () => {
          throw new Error('WebSocket handshake failed')
        },
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof BrowserAttachTimeoutError)
      assert.equal(error.code, 'cdp_attach_failed_after_valid_owned_endpoint')
      assert.match(error.message, /WebSocket handshake failed/i)
      return true
    },
  )
})

test('waitForRemoteBrowserAttach exits early when the launched browser process dies before exposing any debug endpoint', async () => {
  let sleepCalls = 0

  await assert.rejects(
    waitForRemoteBrowserAttach(
      {
        sessionProfile,
        initialUrl: 'https://www.tiktok.com/',
        launchedBrowserPid: 20004,
        maxAttempts: 10,
        pollIntervalMs: 1,
      },
      {
        now: (() => {
          let current = 0
          return () => (current += 50)
        })(),
        sleep: async () => {
          sleepCalls += 1
        },
        inspectDebugPort: () => ({
          candidatePorts: [
            {
              port: getSessionDebugPort(sessionProfile.id),
              source: 'fixed_expected_port' as const,
              ownershipEvidence: 'none' as const,
            },
          ],
          devToolsObservation: { fileState: 'missing' as const, port: null },
        }),
        isProcessAlive: () => false,
        probeRemoteDebuggingEndpoint: async () => ({
          httpReachable: false,
          jsonValid: false,
          webSocketDebuggerUrl: null,
          endpointLooksLikeDevTools: false,
          error: 'connect ECONNREFUSED',
        }),
        getListeningProcessIdForTcpPort: () => null,
        connectToRemoteBrowserAtPort: async () => {
          throw new Error('should not reach attach')
        },
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof BrowserAttachTimeoutError)
      assert.equal(error.code, 'browser_process_exited_before_debug_port')
      return true
    },
  )

  assert.equal(sleepCalls, 2)
})

test('waitForRemoteBrowserAttach allows attach when the fixed port listener pid matches the launched browser pid', async () => {
  let attachedOwnershipEvidence: string | null = null

  const result = await waitForRemoteBrowserAttach(
    {
      sessionProfile,
      initialUrl: 'https://www.tiktok.com/search?q=pregnancy',
      launchedBrowserPid: 25112,
      maxAttempts: 2,
      pollIntervalMs: 1,
    },
    {
      now: (() => {
        let current = 0
        return () => (current += 20)
      })(),
      sleep: async () => {},
      inspectDebugPort: () => ({
        candidatePorts: [
          {
            port: getSessionDebugPort(sessionProfile.id),
            source: 'fixed_expected_port' as const,
            ownershipEvidence: 'none' as const,
          },
        ],
        devToolsObservation: { fileState: 'missing' as const, port: null },
      }),
      isProcessAlive: () => true,
      probeRemoteDebuggingEndpoint: async (port) => ({
        httpReachable: true,
        jsonValid: true,
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/owned`,
        endpointLooksLikeDevTools: true,
        error: null,
      }),
      getListeningProcessIdForTcpPort: () => 25112,
      connectToRemoteBrowserAtPort: async ({ remoteDebuggingPort, attachSource, ownershipEvidence }) => {
        attachedOwnershipEvidence = ownershipEvidence
        return {
          context: { pages: () => [], newPage: async () => ({}) } as never,
          page: {} as never,
          remoteDebuggingPort,
          attachSource,
          ownershipEvidence,
        }
      },
    },
  )

  assert.equal(result.remoteDebuggingPort, getSessionDebugPort(sessionProfile.id))
  assert.equal(result.attachSource, 'fixed_expected_port')
  assert.equal(attachedOwnershipEvidence, 'listener_process')
  assert.equal(result.ownershipEvidence, 'listener_process')
})

test('commandLineProvesRemoteBrowserOwnership requires both profile path and remote debugging port', () => {
  const profilePath = 'C:\\Users\\example\\AppData\\Local\\TKCCLTO\\browser-profiles\\demo-profile'
  const commandLine =
    `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="${profilePath}" --remote-debugging-port=44909 https://www.tiktok.com/search?q=pregnancy`

  assert.equal(
    commandLineProvesRemoteBrowserOwnership({
      commandLine,
      profilePath,
      remoteDebuggingPort: 44909,
    }),
    true,
  )
  assert.equal(
    commandLineProvesRemoteBrowserOwnership({
      commandLine,
      profilePath,
      remoteDebuggingPort: 44910,
    }),
    false,
  )
  assert.equal(
    commandLineProvesRemoteBrowserOwnership({
      commandLine,
      profilePath: 'C:\\Users\\example\\AppData\\Local\\TKCCLTO\\browser-profiles\\other-profile',
      remoteDebuggingPort: 44909,
    }),
    false,
  )
})

test('waitForRemoteBrowserAttach allows attach when the fixed port listener command line proves session ownership', async () => {
  const expectedPort = getSessionDebugPort(sessionProfile.id)
  const profilePath = getSessionProfilePath(sessionProfile.profileDirName)
  let attachedOwnershipEvidence: string | null = null

  const result = await waitForRemoteBrowserAttach(
    {
      sessionProfile,
      initialUrl: 'https://www.tiktok.com/search?q=pregnancy',
      maxAttempts: 2,
      pollIntervalMs: 1,
    },
    {
      now: (() => {
        let current = 0
        return () => (current += 20)
      })(),
      sleep: async () => {},
      inspectDebugPort: () => ({
        candidatePorts: [
          {
            port: expectedPort,
            source: 'fixed_expected_port' as const,
            ownershipEvidence: 'none' as const,
          },
        ],
        devToolsObservation: { fileState: 'missing' as const, port: null },
      }),
      isProcessAlive: () => true,
      probeRemoteDebuggingEndpoint: async (port) => ({
        httpReachable: true,
        jsonValid: true,
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/owned-by-command-line`,
        endpointLooksLikeDevTools: true,
        error: null,
      }),
      getListeningProcessIdForTcpPort: () => 26256,
      getProcessCommandLine: () =>
        `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="${profilePath}" --remote-debugging-port=${expectedPort}`,
      connectToRemoteBrowserAtPort: async ({ remoteDebuggingPort, attachSource, ownershipEvidence }) => {
        attachedOwnershipEvidence = ownershipEvidence
        return {
          context: { pages: () => [], newPage: async () => ({}) } as never,
          page: {} as never,
          remoteDebuggingPort,
          attachSource,
          ownershipEvidence,
        }
      },
    },
  )

  assert.equal(result.remoteDebuggingPort, expectedPort)
  assert.equal(result.attachSource, 'fixed_expected_port')
  assert.equal(attachedOwnershipEvidence, 'process_command_line')
  assert.equal(result.ownershipEvidence, 'process_command_line')
})

test('classifyContextPageOwnership blocks when multiple candidate TikTok pages exist', () => {
  const ownership = classifyContextPageOwnership({
    pageUrls: [
      'https://www.tiktok.com/search?q=pregnancy',
      'https://www.tiktok.com/@demo/video/1234567890',
      'chrome://newtab/',
    ],
    activePageIndex: 0,
  })

  assert.equal(ownership.ok, false)
  assert.equal(ownership.code, 'multiple_candidate_pages')
  assert.deepEqual(ownership.candidatePageIndexes, [0, 1])
})

test('classifyContextPageOwnership blocks when the owned candidate page no longer matches the active page', () => {
  const ownership = classifyContextPageOwnership({
    pageUrls: [
      'https://www.tiktok.com/@demo/video/1234567890',
      'chrome://newtab/',
    ],
    activePageIndex: -1,
  })

  assert.equal(ownership.ok, false)
  assert.equal(ownership.code, 'active_page_missing')
})
