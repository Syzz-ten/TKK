import test from 'node:test'
import assert from 'node:assert/strict'

import {
  BrowserAttachTimeoutError,
  buildRemoteBrowserAttachFailureStateSummary,
  classifyRemoteBrowserAttachFailure,
  formatRemoteBrowserAttachFailureDetails,
  formatRemoteBrowserAttachOperatorMessage,
} from '../src/lib/browser/attach-diagnostics'

const baseDiagnostics = {
  sessionId: 'session-1',
  profilePath: 'C:/profiles/session-1',
  expectedPort: 43001,
  candidatePorts: [43001],
  attempts: 4,
  attachAttempts: 0,
  elapsedMs: 3000,
  devToolsFileState: 'missing' as const,
  observedDevToolsPort: null,
  lastProbePort: 43001,
  lastProbeSource: 'fixed_expected_port' as const,
  lastProbeHttpReachable: false,
  lastProbeJsonValid: false,
  lastProbeWebSocketDebuggerUrl: null,
  lastProbeEndpointLooksLikeDevTools: false,
  lastProbeOwnershipEvidence: 'none' as const,
  lastProbeOwningProcessId: null,
  lastProbeError: 'connect ECONNREFUSED',
  lastAttachPort: null,
  lastAttachError: null,
  launchedBrowserPid: 12345,
  launchedBrowserAlive: false,
}

test('classifyRemoteBrowserAttachFailure detects an early browser-process exit before DevToolsActivePort appears', () => {
  assert.equal(
    classifyRemoteBrowserAttachFailure(baseDiagnostics),
    'browser_process_exited_before_debug_port',
  )
})

test('classifyRemoteBrowserAttachFailure distinguishes a present endpoint that still fails CDP attach', () => {
  assert.equal(
    classifyRemoteBrowserAttachFailure({
      ...baseDiagnostics,
      devToolsFileState: 'present',
      observedDevToolsPort: 43002,
      lastProbeSource: 'devtools_active_port_file',
      lastProbeHttpReachable: true,
      lastProbeJsonValid: true,
      lastProbeWebSocketDebuggerUrl: 'ws://127.0.0.1:43002/devtools/browser/abc',
      lastProbeEndpointLooksLikeDevTools: true,
      lastProbeOwnershipEvidence: 'devtools_active_port_file',
      launchedBrowserAlive: true,
      lastAttachPort: 43002,
      lastAttachError: 'WebSocket closed unexpectedly',
    }),
    'cdp_attach_failed_after_valid_owned_endpoint',
  )
})

test('classifyRemoteBrowserAttachFailure distinguishes a valid but unowned fixed-port endpoint', () => {
  assert.equal(
    classifyRemoteBrowserAttachFailure({
      ...baseDiagnostics,
      launchedBrowserAlive: true,
      lastProbeHttpReachable: true,
      lastProbeJsonValid: true,
      lastProbeWebSocketDebuggerUrl: 'ws://127.0.0.1:43001/devtools/browser/abc',
      lastProbeEndpointLooksLikeDevTools: true,
      lastProbeOwnershipEvidence: 'none',
      lastProbeOwningProcessId: 99999,
      lastProbeError: null,
    }),
    'endpoint_conflicts_with_existing_instance',
  )
})

test('BrowserAttachTimeoutError exposes structured diagnostics and a detailed message', () => {
  const error = new BrowserAttachTimeoutError(baseDiagnostics)

  assert.equal(error.name, 'BrowserAttachTimeoutError')
  assert.equal(error.code, 'browser_process_exited_before_debug_port')
  assert.equal(error.diagnostics.profilePath, 'C:/profiles/session-1')
  assert.match(error.message, /DevToolsActivePort|remote debugging endpoint|browser launch process/i)
})

test('formatRemoteBrowserAttachFailureDetails keeps the attach path diagnosable', () => {
  const message = formatRemoteBrowserAttachFailureDetails({
    ...baseDiagnostics,
    devToolsFileState: 'invalid',
    launchedBrowserAlive: true,
    launchedBrowserPid: 12345,
  })

  assert.match(message, /devToolsFileState=invalid/i)
  assert.match(message, /candidatePorts=43001/i)
  assert.match(message, /launchedBrowserAlive=true/i)
  assert.match(message, /lastProbeOwnershipEvidence=none/i)
  assert.match(message, /lastProbeOwningProcessId=none/i)
})

test('formatRemoteBrowserAttachOperatorMessage gives a concrete retry direction', () => {
  const message = formatRemoteBrowserAttachOperatorMessage({
    ...baseDiagnostics,
    launchedBrowserAlive: true,
    launchedBrowserPid: 12345,
    lastProbeHttpReachable: true,
    lastProbeJsonValid: true,
      lastProbeWebSocketDebuggerUrl: 'ws://127.0.0.1:43001/devtools/browser/abc',
      lastProbeEndpointLooksLikeDevTools: true,
      lastProbeOwnershipEvidence: 'none',
      lastProbeOwningProcessId: 99999,
      lastProbeError: null,
    })

  assert.match(message, /旧窗口|占用|关闭|重试/i)
})

test('buildRemoteBrowserAttachFailureStateSummary keeps attach failures at run level instead of falsely failing the whole business task', () => {
  const summary = buildRemoteBrowserAttachFailureStateSummary(baseDiagnostics)

  assert.equal(summary.crawlSession.status, 'failed')
  assert.equal(summary.session.loginState, 'uncertain')
  assert.equal(summary.session.loginStateDetail, 'attach_failed')
  assert.equal(summary.sourcingTask.status, 'active')
  assert.match(summary.sourcingTask.progressNote, /Latest run failed before browser attach/i)
})
