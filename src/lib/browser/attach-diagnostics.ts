export type RemoteBrowserDebugFileState = 'missing' | 'invalid' | 'present'

export type RemoteBrowserEndpointSource = 'devtools_active_port_file' | 'fixed_expected_port'
export type RemoteBrowserOwnershipEvidence =
  | 'devtools_active_port_file'
  | 'listener_process'
  | 'process_command_line'
  | 'none'

export type RemoteBrowserAttachFailureCode =
  | 'browser_process_exited_before_debug_port'
  | 'debug_port_file_missing'
  | 'debug_port_file_invalid'
  | 'endpoint_not_devtools_json'
  | 'endpoint_missing_websocket_url'
  | 'endpoint_unowned_without_debug_file'
  | 'endpoint_conflicts_with_existing_instance'
  | 'owned_endpoint_unreachable'
  | 'cdp_attach_failed_after_valid_owned_endpoint'

export interface RemoteBrowserAttachDiagnostics {
  sessionId: string
  profilePath: string
  expectedPort: number
  candidatePorts: number[]
  attempts: number
  attachAttempts: number
  elapsedMs: number
  devToolsFileState: RemoteBrowserDebugFileState
  observedDevToolsPort: number | null
  lastProbePort: number | null
  lastProbeSource: RemoteBrowserEndpointSource | null
  lastProbeHttpReachable: boolean
  lastProbeJsonValid: boolean
  lastProbeWebSocketDebuggerUrl: string | null
  lastProbeEndpointLooksLikeDevTools: boolean
  lastProbeOwnershipEvidence: RemoteBrowserOwnershipEvidence
  lastProbeOwningProcessId: number | null
  lastProbeError: string | null
  lastAttachPort: number | null
  lastAttachError: string | null
  launchedBrowserPid: number | null
  launchedBrowserAlive: boolean | null
}

export function classifyRemoteBrowserAttachFailure(
  diagnostics: RemoteBrowserAttachDiagnostics,
): RemoteBrowserAttachFailureCode {
  if (diagnostics.lastAttachError) {
    return 'cdp_attach_failed_after_valid_owned_endpoint'
  }

  if (diagnostics.lastProbeHttpReachable && !diagnostics.lastProbeJsonValid) {
    return 'endpoint_not_devtools_json'
  }

  if (diagnostics.lastProbeJsonValid && !diagnostics.lastProbeWebSocketDebuggerUrl) {
    return 'endpoint_missing_websocket_url'
  }

  if (
    diagnostics.lastProbeEndpointLooksLikeDevTools &&
    diagnostics.lastProbeOwnershipEvidence === 'none' &&
    diagnostics.lastProbeOwningProcessId != null &&
    diagnostics.launchedBrowserPid != null &&
    diagnostics.lastProbeOwningProcessId !== diagnostics.launchedBrowserPid
  ) {
    return 'endpoint_conflicts_with_existing_instance'
  }

  if (
    diagnostics.lastProbeEndpointLooksLikeDevTools &&
    diagnostics.lastProbeOwnershipEvidence === 'none'
  ) {
    return 'endpoint_unowned_without_debug_file'
  }

  if (
    diagnostics.devToolsFileState === 'present' &&
    diagnostics.lastProbeSource === 'devtools_active_port_file' &&
    !diagnostics.lastProbeHttpReachable
  ) {
    return 'owned_endpoint_unreachable'
  }

  if (
    diagnostics.launchedBrowserPid &&
    diagnostics.launchedBrowserAlive === false &&
    diagnostics.devToolsFileState === 'missing'
  ) {
    return 'browser_process_exited_before_debug_port'
  }

  if (diagnostics.devToolsFileState === 'missing') {
    return 'debug_port_file_missing'
  }

  if (diagnostics.devToolsFileState === 'invalid') {
    return 'debug_port_file_invalid'
  }

  return 'owned_endpoint_unreachable'
}

function buildFailureHeadline(code: RemoteBrowserAttachFailureCode) {
  switch (code) {
    case 'browser_process_exited_before_debug_port':
      return 'The browser launch process exited before a usable remote debugging endpoint appeared.'
    case 'debug_port_file_missing':
      return 'The browser window opened, but DevToolsActivePort never appeared in the saved profile.'
    case 'debug_port_file_invalid':
      return 'The browser wrote an unreadable DevToolsActivePort file, so the worker could not discover a usable CDP port.'
    case 'endpoint_not_devtools_json':
      return 'The expected port responded over HTTP, but /json/version was not a valid DevTools JSON payload.'
    case 'endpoint_missing_websocket_url':
      return 'The expected port returned JSON, but it did not expose a usable webSocketDebuggerUrl.'
    case 'endpoint_unowned_without_debug_file':
      return 'A DevTools-like endpoint answered on the fixed port, but there was no evidence that it belonged to this newly launched browser instance.'
    case 'endpoint_conflicts_with_existing_instance':
      return 'The fixed port answered like a DevTools endpoint, but the launched browser process exited before writing DevToolsActivePort, which strongly suggests another browser instance already owned that profile or port.'
    case 'owned_endpoint_unreachable':
      return 'The saved profile exposed an owned debug port, but the remote debugging endpoint still never became reachable.'
    case 'cdp_attach_failed_after_valid_owned_endpoint':
      return 'A valid owned remote debugging endpoint was found, but chromium.connectOverCDP still could not attach.'
  }
}

export function formatRemoteBrowserAttachFailureDetails(
  diagnostics: RemoteBrowserAttachDiagnostics,
) {
  const code = classifyRemoteBrowserAttachFailure(diagnostics)
  const headline = buildFailureHeadline(code)
  const detailParts = [
    `code=${code}`,
    `session=${diagnostics.sessionId}`,
    `profile=${diagnostics.profilePath}`,
    `expectedPort=${diagnostics.expectedPort}`,
    `observedDevToolsPort=${diagnostics.observedDevToolsPort ?? 'none'}`,
    `devToolsFileState=${diagnostics.devToolsFileState}`,
    `candidatePorts=${diagnostics.candidatePorts.length > 0 ? diagnostics.candidatePorts.join(',') : 'none'}`,
    `attempts=${diagnostics.attempts}`,
    `attachAttempts=${diagnostics.attachAttempts}`,
    `elapsedMs=${diagnostics.elapsedMs}`,
    `launchedBrowserPid=${diagnostics.launchedBrowserPid ?? 'none'}`,
    `launchedBrowserAlive=${diagnostics.launchedBrowserAlive == null ? 'unknown' : String(diagnostics.launchedBrowserAlive)}`,
    `lastProbePort=${diagnostics.lastProbePort ?? 'none'}`,
    `lastProbeSource=${diagnostics.lastProbeSource ?? 'none'}`,
    `lastProbeHttpReachable=${String(diagnostics.lastProbeHttpReachable)}`,
    `lastProbeJsonValid=${String(diagnostics.lastProbeJsonValid)}`,
    `lastProbeWebSocketDebuggerUrl=${diagnostics.lastProbeWebSocketDebuggerUrl ?? 'none'}`,
    `lastProbeEndpointLooksLikeDevTools=${String(diagnostics.lastProbeEndpointLooksLikeDevTools)}`,
    `lastProbeOwnershipEvidence=${diagnostics.lastProbeOwnershipEvidence}`,
    `lastProbeOwningProcessId=${diagnostics.lastProbeOwningProcessId ?? 'none'}`,
    `lastProbeError=${diagnostics.lastProbeError ?? 'none'}`,
    `lastAttachPort=${diagnostics.lastAttachPort ?? 'none'}`,
    `lastAttachError=${diagnostics.lastAttachError ?? 'none'}`,
  ]

  return `${headline} ${detailParts.join('; ')}`
}

export function formatRemoteBrowserAttachOperatorMessage(
  diagnostics: RemoteBrowserAttachDiagnostics,
) {
  const code = classifyRemoteBrowserAttachFailure(diagnostics)

  switch (code) {
    case 'browser_process_exited_before_debug_port':
      return '浏览器窗口被打开了，但承载远程调试端口的启动进程过早退出，worker 没能真正接管这个浏览器环境。请重新从项目里打开该会话后再试。'
    case 'debug_port_file_missing':
      return '浏览器窗口已经出现，但保存的会话档案里一直没有生成可用的 DevToolsActivePort 文件，所以 worker 还没有拿到足够的归属证据。请关闭旧的同档案浏览器窗口后，从项目里重新打开该会话。'
    case 'debug_port_file_invalid':
      return '浏览器写出了异常的 DevToolsActivePort 文件，worker 读不到有效端口，因此无法 attach。建议重新打开这个会话并再次验证。'
    case 'endpoint_not_devtools_json':
      return '固定端口虽然有 HTTP 响应，但它返回的不是合法的 DevTools JSON，所以这不是当前任务可以接管的浏览器调试入口。请关闭旧实例后重新从项目打开该会话。'
    case 'endpoint_missing_websocket_url':
      return '固定端口返回了 JSON，但没有可用的 webSocketDebuggerUrl，因此这不是当前任务可以接管的 DevTools endpoint。请关闭旧实例后重新打开会话。'
    case 'endpoint_unowned_without_debug_file':
      return '固定端口返回了看起来像 DevTools 的响应，但当前会话没有写出 DevToolsActivePort，端口监听进程也无法证明属于本次启动实例，因此已拒绝盲连。请关闭占用该档案的旧浏览器窗口后重试。'
    case 'endpoint_conflicts_with_existing_instance':
      return '检测到固定端口上存在看起来可用的 DevTools endpoint，但监听该端口的进程并不属于本次启动实例，这通常表示旧实例已经占用了该档案或端口。请关闭旧窗口后重新从项目打开该会话。'
    case 'owned_endpoint_unreachable':
      return '当前会话已经给出了自己的调试端口，但该端口始终不可达，因此 worker 还没真正接管浏览器。请保留当前窗口并重新验证；若重复出现，需要继续检查本机浏览器环境。'
    case 'cdp_attach_failed_after_valid_owned_endpoint':
      return '已经找到了属于当前会话的有效 DevTools endpoint，但 CDP attach 仍然失败。请保留当前窗口并重试；如果重复出现，需要继续检查该浏览器环境本身。'
  }
}

export class BrowserAttachTimeoutError extends Error {
  readonly diagnostics: RemoteBrowserAttachDiagnostics
  readonly code: RemoteBrowserAttachFailureCode

  constructor(diagnostics: RemoteBrowserAttachDiagnostics) {
    super(formatRemoteBrowserAttachFailureDetails(diagnostics))
    this.name = 'BrowserAttachTimeoutError'
    this.diagnostics = diagnostics
    this.code = classifyRemoteBrowserAttachFailure(diagnostics)
  }
}

export function buildRemoteBrowserAttachFailureStateSummary(
  diagnostics: RemoteBrowserAttachDiagnostics,
) {
  const operatorMessage = formatRemoteBrowserAttachOperatorMessage(diagnostics)
  const detailMessage = formatRemoteBrowserAttachFailureDetails(diagnostics)

  return {
    crawlSession: {
      status: 'failed' as const,
      progressNote: 'The crawl worker stopped before browser control was established.',
      lastErrorText: detailMessage,
    },
    session: {
      loginState: 'uncertain' as const,
      loginStateDetail: 'attach_failed' as const,
      message: operatorMessage,
    },
    sourcingTask: {
      status: 'active' as const,
      progressNote: `Latest run failed before browser attach. ${operatorMessage}`,
    },
    eventMessage: detailMessage,
  }
}
