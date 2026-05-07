import { ensureScriptEnvLoaded } from './load-env'
import {
  BrowserAttachTimeoutError,
  formatRemoteBrowserAttachFailureDetails,
  formatRemoteBrowserAttachOperatorMessage,
} from '../src/lib/browser/attach-diagnostics'
import { launchSessionBrowser } from '../src/lib/browser/launch'
import { updateSessionProfileLoginState, getSessionProfileById } from '../src/lib/repository'
import {
  collectTikTokSessionStateSample,
  inferTikTokSessionState,
  resolvePersistedTikTokSessionState,
} from '../src/lib/tiktok/session-state'

ensureScriptEnvLoaded()

function finishProcess() {
  setTimeout(() => process.exit(0), 0)
}

async function main() {
  const sessionId = process.argv[2]
  const initialUrl = process.argv[3] || 'https://www.tiktok.com/'

  if (!sessionId) {
    throw new Error('Missing session id for session-state-check worker.')
  }

  const sessionProfile = getSessionProfileById(sessionId)
  if (!sessionProfile) {
    throw new Error(`Session profile not found for ${sessionId}.`)
  }

  updateSessionProfileLoginState({
    sessionId,
    loginState: 'checking',
    loginStateDetail: 'unknown',
    message: 'Opening the saved browser profile and checking whether TikTok still looks usable.',
  })

  const { page } = await launchSessionBrowser({ sessionProfile, initialUrl })
  const startedAt = Date.now()

  while (Date.now() - startedAt < 90000 && !page.isClosed()) {
    const sample = await collectTikTokSessionStateSample(page)
    const inferred = inferTikTokSessionState(sample)
    const resolved = resolvePersistedTikTokSessionState(sessionProfile.loginState, inferred)

    updateSessionProfileLoginState({
      sessionId,
      loginState: resolved.state,
      loginStateDetail: resolved.detail,
      message: resolved.message,
    })

    if (resolved.state !== 'checking') {
      finishProcess()
      return
    }

    await page.waitForTimeout(2000)
  }

  updateSessionProfileLoginState({
    sessionId,
    loginState: 'uncertain',
    loginStateDetail: 'page_not_stable',
    message: 'The saved browser profile was opened, but the TikTok page did not stabilize into a clearly reusable state yet.',
  })
  finishProcess()
}


main().catch((error) => {
  if (error instanceof BrowserAttachTimeoutError) {
    const sessionId = process.argv[2]
    if (sessionId) {
      updateSessionProfileLoginState({
        sessionId,
        loginState: 'uncertain',
        loginStateDetail: 'attach_failed',
        message: formatRemoteBrowserAttachOperatorMessage(error.diagnostics),
      })
    }

    console.error(formatRemoteBrowserAttachFailureDetails(error.diagnostics))
    process.exitCode = 1
    return
  }

  console.error(error)
  process.exitCode = 1
})
