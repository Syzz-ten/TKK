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

type SessionBrowser = Awaited<ReturnType<typeof launchSessionBrowser>>

async function closeSessionCheckWindow(sessionBrowser: SessionBrowser) {
  if (sessionBrowser.launchMode !== 'spawned') {
    return
  }

  if (sessionBrowser.page.isClosed()) {
    return
  }

  await sessionBrowser.page.close({ runBeforeUnload: false }).catch(() => undefined)
}

function finishProcess(exitCode = typeof process.exitCode === 'number' ? process.exitCode : 0) {
  setTimeout(() => process.exit(exitCode), 0)
}

function formatWorkerErrorSummary(error: unknown) {
  const rawMessage = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : 'Session state check failed unexpectedly.'
  const normalizedMessage = rawMessage.replace(/\s+/g, ' ').trim() || 'Session state check failed unexpectedly.'

  if (normalizedMessage.length <= 160) {
    return normalizedMessage
  }

  return `${normalizedMessage.slice(0, 157)}...`
}

async function main() {
  const sessionId = process.argv[2]
  const initialUrl = process.argv[3] || 'https://www.tiktok.com/'
  let sessionBrowser: SessionBrowser | null = null

  try {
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
      loginStateDetail: 'state_checking',
      message: 'Opening the saved browser profile and checking whether TikTok still looks usable.',
    })

    sessionBrowser = await launchSessionBrowser({ sessionProfile, initialUrl })
    const { page } = sessionBrowser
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
  } catch (error) {
    if (sessionId) {
      if (error instanceof BrowserAttachTimeoutError) {
        updateSessionProfileLoginState({
          sessionId,
          loginState: 'uncertain',
          loginStateDetail: 'attach_failed',
          message: formatRemoteBrowserAttachOperatorMessage(error.diagnostics),
        })
      } else {
        updateSessionProfileLoginState({
          sessionId,
          loginState: 'uncertain',
          loginStateDetail: 'navigation_error',
          message: `Session state check failed: ${formatWorkerErrorSummary(error)}`,
        })
      }
    }

    if (error instanceof BrowserAttachTimeoutError) {
      console.error(formatRemoteBrowserAttachFailureDetails(error.diagnostics))
    } else {
      console.error(error)
    }
    process.exitCode = 1
  } finally {
    if (sessionBrowser) {
      await closeSessionCheckWindow(sessionBrowser)
    }
    finishProcess()
  }
}


main().catch((error) => {
  console.error(error)
  process.exitCode = 1
  finishProcess()
})
