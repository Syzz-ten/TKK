import { ensureScriptEnvLoaded } from './load-env'
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launchSessionBrowser, inspectContextPageOwnership } from '../src/lib/browser/launch'
import { buildTikTokSearchUrl } from '../src/lib/browser/paths'
import { enterTikTokPlaybackFromSearch } from '../src/lib/tiktok/enter-playback'
import { extractCurrentTikTokVideo } from '../src/lib/tiktok/extract-current-video'
import {
  assessTikTokPlaybackStability,
  collectTikTokSessionStateSample,
  inferTikTokSessionState,
} from '../src/lib/tiktok/session-state'
import { advanceToNextTikTokVideo } from '../src/lib/tiktok/player-navigation'
import { getActiveSessionProfile, listSessionProfiles } from '../src/lib/repository'

ensureScriptEnvLoaded()

const smokeLogPath = join(process.cwd(), '.data', 'phase-a-smoke.log')

function logSmoke(message: string) {
  const line = `[${new Date().toISOString()}] ${message}`
  console.log(message)
  mkdirSync(dirname(smokeLogPath), { recursive: true })
  appendFileSync(smokeLogPath, `${line}\n`, 'utf8')
}

async function waitForStablePlayback(page: Awaited<ReturnType<typeof launchSessionBrowser>>['page']) {
  let stableVideoId: string | null = null
  let stablePasses = 0
  let lastObservedReason: string | null = null

  for (let attempt = 0; attempt < 14; attempt += 1) {
    const sample = await collectTikTokSessionStateSample(page)
    const inferredState = inferTikTokSessionState(sample)
    const currentVideo = await extractCurrentTikTokVideo(page)
    const stability = assessTikTokPlaybackStability({
      inferredState,
      sample,
      platformVideoId: currentVideo.platformVideoId,
    })

    lastObservedReason = stability.reason

    if (!stability.ready || !currentVideo.platformVideoId || !currentVideo.url) {
      stableVideoId = null
      stablePasses = 0
      await page.waitForTimeout(700)
      continue
    }

    if (stableVideoId !== currentVideo.platformVideoId) {
      stableVideoId = currentVideo.platformVideoId
      stablePasses = 1
      await page.waitForTimeout(500)
      continue
    }

    stablePasses += 1
    if (stablePasses >= 2) {
      return {
        currentVideo,
        inferredState,
        attempts: attempt + 1,
        stabilityReason: stability.reason,
      }
    }

    await page.waitForTimeout(400)
  }

  throw new Error(`Playback never reached a stable, processable video state. Last observed reason: ${lastObservedReason ?? 'unknown'}.`)
}

async function main() {
  const keyword = process.argv[2] ?? 'pregnancy'
  logSmoke(`[phase-a-smoke] selecting session for keyword "${keyword}"`)
  const sessionProfile =
    getActiveSessionProfile() ??
    listSessionProfiles().find((session) => session.loginState === 'ready') ??
    null

  if (!sessionProfile) {
    throw new Error('No active or ready session profile is available for the Phase A smoke validation.')
  }

  const initialUrl = buildTikTokSearchUrl(keyword)
  logSmoke(`[phase-a-smoke] launching or attaching browser for session "${sessionProfile.name}"`)
  const launched = await launchSessionBrowser({
    sessionProfile,
    initialUrl,
  })
  logSmoke(
    `[phase-a-smoke] browser attached via ${launched.launchMode} / ${launched.attachSource} / ownership=${launched.ownershipEvidence}`,
  )

  const ownershipBeforeEntry = inspectContextPageOwnership(launched.page.context(), launched.page)
  if (!ownershipBeforeEntry.ok) {
    throw new Error(`Ownership failed before playback entry: ${ownershipBeforeEntry.message}`)
  }

  logSmoke('[phase-a-smoke] entering playback from search results')
  const entry = await enterTikTokPlaybackFromSearch(launched.page)
  if (!entry.entered) {
    throw new Error(`Playback entry failed: ${entry.failureReason ?? 'unknown failure'}`)
  }
  logSmoke(`[phase-a-smoke] playback entered at ${entry.targetUrl ?? 'unknown url'}`)

  const ownershipAfterEntry = inspectContextPageOwnership(launched.page.context(), launched.page)
  if (!ownershipAfterEntry.ok) {
    throw new Error(`Ownership failed after playback entry: ${ownershipAfterEntry.message}`)
  }

  logSmoke('[phase-a-smoke] waiting for stable playback')
  const stablePlayback = await waitForStablePlayback(launched.page)
  logSmoke(
    `[phase-a-smoke] stable playback confirmed on ${stablePlayback.currentVideo.platformVideoId} after ${stablePlayback.attempts} checks`,
  )
  const stableVideoId = stablePlayback.currentVideo.platformVideoId
  if (!stableVideoId) {
    throw new Error('Stable playback returned without a platform video id.')
  }
  logSmoke('[phase-a-smoke] advancing to next video once')
  const advanceResult = await advanceToNextTikTokVideo(launched.page, stableVideoId)
  await launched.page.waitForTimeout(1200)
  const nextVideo = await extractCurrentTikTokVideo(launched.page)

  const summary = {
    sessionId: sessionProfile.id,
    sessionName: sessionProfile.name,
    keyword,
    launchMode: launched.launchMode,
    attachSource: launched.attachSource,
    ownershipEvidence: launched.ownershipEvidence,
    searchUrl: initialUrl,
    enteredPlaybackUrl: entry.targetUrl,
    stableVideoId,
    stableAttempts: stablePlayback.attempts,
    advanceResult,
    nextVideoId: nextVideo.platformVideoId,
    ownershipBeforeEntry: ownershipBeforeEntry.code,
    ownershipAfterEntry: ownershipAfterEntry.code,
  }

  logSmoke(`[phase-a-smoke] summary ${JSON.stringify(summary)}`)
  console.log(JSON.stringify(summary, null, 2))
  process.exit(0)
}

main().catch((error) => {
  console.error(error)
  appendFileSync(smokeLogPath, `[${new Date().toISOString()}] [phase-a-smoke] failed ${error instanceof Error ? error.stack : String(error)}\n`, 'utf8')
  process.exit(1)
})
