import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { chromium } from 'playwright-core'

import { ensureScriptEnvLoaded } from './load-env'
import {
  getActiveSessionProfile,
  getCrawlSessionById,
  listSessionProfiles,
  listCrawlSessionEvents,
  listTaskPresets,
} from '../src/lib/repository'
import type { CrawlSession, CrawlSessionEvent, TaskPreset } from '../src/lib/types'

ensureScriptEnvLoaded()

const smokeLogPath = join(process.cwd(), '.data', 'phase-a-ui-task-smoke.log')
const taskUrl = process.env.TKCCLTO_TASKS_URL ?? 'http://127.0.0.1:3000/tasks'
const keyword = process.argv[2] ?? 'pregnancy'

function logSmoke(message: string) {
  const line = `[${new Date().toISOString()}] ${message}`
  console.log(message)
  mkdirSync(dirname(smokeLogPath), { recursive: true })
  appendFileSync(smokeLogPath, `${line}\n`, 'utf8')
}

function chooseSmokePreset(presets: TaskPreset[]) {
  return [...presets]
    .filter((preset) => preset.keywordText.toLowerCase().includes(keyword.toLowerCase()) || keyword.toLowerCase().includes(preset.keywordText.toLowerCase()))
    .sort((left, right) => left.collectedCountLimit - right.collectedCountLimit || left.approvedCountTarget - right.approvedCountTarget)[0]
    ?? [...presets].sort((left, right) => left.collectedCountLimit - right.collectedCountLimit || left.approvedCountTarget - right.approvedCountTarget)[0]
}

function eventTypes(events: CrawlSessionEvent[]) {
  return events.map((event) => event.eventType)
}

function firstEventIndex(events: CrawlSessionEvent[], eventType: string) {
  return events.findIndex((event) => event.eventType === eventType)
}

function hasEvent(events: CrawlSessionEvent[], eventType: string) {
  return firstEventIndex(events, eventType) >= 0
}

function assertUiPathPhaseA(events: CrawlSessionEvent[], crawlSession: CrawlSession) {
  const ordered = [...events].sort((left, right) => left.createdAt.localeCompare(right.createdAt))
  const types = eventTypes(ordered)
  const attachedIndex = firstEventIndex(ordered, 'browser_attached')
  const enteredIndex = firstEventIndex(ordered, 'entered_playback_page')
  const stabilityIndex = firstEventIndex(ordered, 'waiting_for_video_stability')
  const queuedIndex = firstEventIndex(ordered, 'queued_candidate')
  const advancedIndex = firstEventIndex(ordered, 'advanced_video')

  const failures: string[] = []
  if (attachedIndex < 0) failures.push('missing browser_attached')
  if (enteredIndex < 0) failures.push('missing entered_playback_page')
  if (stabilityIndex < 0) failures.push('missing waiting_for_video_stability')
  if (queuedIndex < 0) failures.push('missing queued_candidate')
  if (advancedIndex < 0) failures.push('missing advanced_video')
  if (attachedIndex >= 0 && enteredIndex >= 0 && attachedIndex > enteredIndex) {
    failures.push('entered_playback_page happened before browser_attached')
  }
  if (enteredIndex >= 0 && stabilityIndex >= 0 && enteredIndex > stabilityIndex) {
    failures.push('video stability gate happened before playback entry')
  }
  if (stabilityIndex >= 0 && advancedIndex >= 0 && stabilityIndex > advancedIndex) {
    failures.push('advanced_video happened before video stability gate')
  }
  if (queuedIndex >= 0 && advancedIndex >= 0 && queuedIndex > advancedIndex) {
    failures.push('advanced_video happened before a candidate was queued')
  }
  if (hasEvent(ordered, 'ownership_blocked')) {
    failures.push('ownership_blocked was emitted')
  }
  if (types.filter((type) => type === 'browser_attached').length !== 1) {
    failures.push(`expected exactly one browser_attached event, got ${types.filter((type) => type === 'browser_attached').length}`)
  }
  if (crawlSession.lastErrorText) {
    failures.push(`crawl session has lastErrorText: ${crawlSession.lastErrorText}`)
  }
  if (crawlSession.status === 'failed' || crawlSession.status === 'paused') {
    failures.push(`crawl session stopped in ${crawlSession.status}`)
  }

  return {
    ok: failures.length === 0,
    failures,
    eventTypes: types,
    orderedEvents: ordered.map((event) => ({
      eventType: event.eventType,
      message: event.message,
      createdAt: event.createdAt,
    })),
  }
}

async function waitForUiPathPhaseA(crawlSessionId: string) {
  const startedAt = Date.now()
  let lastSession: CrawlSession | null = null
  let lastEvents: CrawlSessionEvent[] = []

  while (Date.now() - startedAt < 180_000) {
    const crawlSession = getCrawlSessionById(crawlSessionId)
    const events = listCrawlSessionEvents(crawlSessionId, 80)
    lastSession = crawlSession
    lastEvents = events

    if (crawlSession) {
      const result = assertUiPathPhaseA(events, crawlSession)
      if (result.ok) {
        return {
          crawlSession,
          events,
          result,
        }
      }

      if (crawlSession.status === 'failed' || crawlSession.status === 'paused') {
        throw new Error(
          `UI path run stopped before Phase A passed. Status=${crawlSession.status}; failures=${result.failures.join('; ') || 'unknown'}`,
        )
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 1500))
  }

  const lastResult = lastSession ? assertUiPathPhaseA(lastEvents, lastSession) : null
  throw new Error(
    `Timed out waiting for normal UI task path to pass Phase A. Last session=${lastSession?.id ?? 'none'}; failures=${
      lastResult?.failures.join('; ') ?? 'session not found'
    }`,
  )
}

async function main() {
  const activeSession = getActiveSessionProfile()
  const sessionProfile = (activeSession?.loginState === 'ready' ? activeSession : null)
    ?? listSessionProfiles().find((session) => session.loginState === 'ready')
    ?? activeSession

  if (!sessionProfile) {
    throw new Error('No session profile is available for normal UI task smoke validation.')
  }

  const preset = chooseSmokePreset(listTaskPresets())
  if (!preset) {
    throw new Error('No visible task preset is available for normal UI task smoke validation.')
  }

  logSmoke(`[phase-a-ui] opening ${taskUrl}`)
  logSmoke(
    `[phase-a-ui] selected session="${sessionProfile.name}" (${sessionProfile.loginState}) preset="${preset.name}" limit=${preset.collectedCountLimit}`,
  )

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: false,
  })
  const page = await browser.newPage()

  try {
    await page.goto(taskUrl, { waitUntil: 'domcontentloaded' })
    await page.locator('#sessionId').selectOption(sessionProfile.id)
    await page.locator('#presetId').selectOption(preset.id)
    await page.locator('#keywordText').fill(keyword)

    logSmoke('[phase-a-ui] clicking the real task start button on /tasks')
    await Promise.all([
      page.waitForURL(/\/tasks\?(runStarted|runBlocked)=1/, {
        timeout: 70_000,
        waitUntil: 'domcontentloaded',
      }),
      page.getByRole('button', { name: /启动采集任务|Start crawl task/i }).first().click(),
    ])

    const redirectedUrl = new URL(page.url())
    const blocked = redirectedUrl.searchParams.get('runBlocked')
    if (blocked) {
      throw new Error(`Normal UI task path was blocked before launch. sessionState=${redirectedUrl.searchParams.get('sessionState') ?? 'unknown'}`)
    }

    const crawlSessionId = redirectedUrl.searchParams.get('crawlSessionId')
    if (!crawlSessionId) {
      throw new Error(`Normal UI task path did not return a crawlSessionId. URL=${page.url()}`)
    }

    logSmoke(`[phase-a-ui] created crawl session ${crawlSessionId}; waiting for Phase A event chain`)
    const validation = await waitForUiPathPhaseA(crawlSessionId)
    const orderedEvents = [...validation.events].sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    const summary = {
      crawlSessionId,
      sourcingTaskId: validation.crawlSession.sourcingTaskId,
      sessionName: validation.crawlSession.sessionProfileName,
      presetName: validation.crawlSession.presetName,
      keyword: validation.crawlSession.keywordText,
      status: validation.crawlSession.status,
      collectedCount: validation.crawlSession.collectedCount,
      eventChain: orderedEvents.map((event) => event.eventType),
      keyEvents: validation.result.orderedEvents.filter((event) =>
        ['browser_attached', 'entered_playback_page', 'waiting_for_video_stability', 'queued_candidate', 'advanced_video'].includes(event.eventType),
      ),
    }

    logSmoke(`[phase-a-ui] PASS ${JSON.stringify(summary)}`)
    console.log(JSON.stringify(summary, null, 2))
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error)
  console.error(message)
  mkdirSync(dirname(smokeLogPath), { recursive: true })
  appendFileSync(smokeLogPath, `[${new Date().toISOString()}] [phase-a-ui] FAILED ${message}\n`, 'utf8')
  process.exit(1)
})
