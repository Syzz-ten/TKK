import { ensureScriptEnvLoaded } from './load-env'
import {
  BrowserAttachTimeoutError,
  formatRemoteBrowserAttachFailureDetails,
  formatRemoteBrowserAttachOperatorMessage,
} from '../src/lib/browser/attach-diagnostics'
import { launchSessionBrowser } from '../src/lib/browser/launch'
import { getSessionProfileById, updateSessionProfileLoginState } from '../src/lib/repository'

ensureScriptEnvLoaded()

async function main() {
  const sessionId = process.argv[2]
  const initialUrl = process.argv[3] || 'https://www.tiktok.com/'

  if (!sessionId) {
    throw new Error('Missing session id for manual-session-launcher worker.')
  }

  const sessionProfile = getSessionProfileById(sessionId)
  if (!sessionProfile) {
    throw new Error(`Session profile not found for ${sessionId}.`)
  }

  await launchSessionBrowser({
    sessionProfile,
    initialUrl,
    forceNavigateToInitialUrl: true,
  })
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
