import { ensureScriptEnvLoaded } from './load-env'
import { launchSessionBrowser } from '../src/lib/browser/launch'
import { getSessionProfileById } from '../src/lib/repository'

ensureScriptEnvLoaded()

async function main() {
  const sessionId = process.argv[2]
  const initialUrl = process.argv[3] || 'https://www.tiktok.com/'

  if (!sessionId) {
    throw new Error('Missing session id for session-launcher worker.')
  }

  const sessionProfile = getSessionProfileById(sessionId)
  if (!sessionProfile) {
    throw new Error(`Session profile not found for ${sessionId}.`)
  }

  const { context } = await launchSessionBrowser({ sessionProfile, initialUrl })
  await new Promise<void>((resolve) => context.once('close', () => resolve()))
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

