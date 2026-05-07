import type { Locator, Page } from 'playwright-core'

import { extractCurrentTikTokVideo } from '@/lib/tiktok/extract-current-video'
import { collectTikTokSessionStateSample, inferTikTokSessionState } from '@/lib/tiktok/session-state'

export const NEXT_VIDEO_BUTTON_SELECTORS = [
  'button[data-e2e*="next"]',
  '[data-e2e*="next-video"]',
  '[data-e2e*="arrow-bottom"]',
  '[data-e2e*="arrow-down"]',
  'button[aria-label*="Next"]',
  'button[aria-label*="next"]',
  'button[aria-label*="down"]',
  'button[aria-label*="下一"]',
  'button[aria-label*="下一个"]',
  'button[aria-label*="下翻"]',
] as const

export type AdvanceFailureCode =
  | 'page_closed'
  | 'next_control_not_found'
  | 'next_control_not_clickable'
  | 'click_no_video_change'
  | 'blocked_by_login_overlay'
  | 'blocked_by_other_overlay'
  | 'not_in_playback_context'
  | 'navigation_failed'

interface WaitForNextVideoResult {
  nextVideoId: string | null
  lastObservedVideoId: string | null
  pageClosed: boolean
}

export interface AdvanceVideoResult {
  advanced: boolean
  method: string | null
  nextVideoId: string | null
  attemptedMethods: string[]
  failureCode: AdvanceFailureCode | null
  failureReason: string | null
  lastObservedVideoId: string | null
}

interface NextControlCandidate {
  locator: Locator
  selector: string
}

function looksLikeStablePlaybackNavBox(box: { x: number; y: number; width: number; height: number }, viewport: { width: number; height: number }) {
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2

  if (centerX < viewport.width * 0.54 || centerX > viewport.width * 0.82) {
    return false
  }

  if (centerY < viewport.height * 0.38 || centerY > viewport.height * 0.84) {
    return false
  }

  if (box.width < 28 || box.width > 96 || box.height < 28 || box.height > 96) {
    return false
  }

  return true
}

async function findPositionalNextControl(page: Page): Promise<NextControlCandidate | null> {
  const viewport = page.viewportSize()
  if (!viewport) {
    return null
  }

  const buttons = page.locator('button')
  let bestCandidate: (NextControlCandidate & { score: number }) | null = null

  for (let index = 0; index < Math.min(await buttons.count(), 40); index += 1) {
    const locator = buttons.nth(index)

    try {
      if (!(await locator.isVisible())) {
        continue
      }

      const box = await locator.boundingBox()
      if (!box || !looksLikeStablePlaybackNavBox(box, viewport)) {
        continue
      }

      const text = (await locator.innerText().catch(() => '')).trim()
      if (/\d/.test(text) || text.length > 8) {
        continue
      }

      const ariaLabel = ((await locator.getAttribute('aria-label').catch(() => '')) ?? '').trim()
      const title = ((await locator.getAttribute('title').catch(() => '')) ?? '').trim()
      const descriptor = `${ariaLabel} ${title} ${text}`.toLowerCase()
      const centerX = box.x + box.width / 2
      const centerY = box.y + box.height / 2
      const targetX = viewport.width * 0.72
      const targetY = viewport.height * 0.64
      let score = Math.abs(centerY - targetY) + Math.abs(centerX - targetX) * 0.6

      if (/next|down|arrow|下一|下一个|下翻/.test(descriptor)) {
        score -= 160
      }

      if (!bestCandidate || score < bestCandidate.score) {
        bestCandidate = {
          locator,
          selector: `positional:right-rail-button-${index}`,
          score,
        }
      }
    } catch {
      // Ignore transient DOM failures and continue scanning visible buttons.
    }
  }

  return bestCandidate
    ? {
        locator: bestCandidate.locator,
        selector: bestCandidate.selector,
      }
    : null
}

async function waitForNextVideo(page: Page, previousVideoId: string, timeoutMs = 5000): Promise<WaitForNextVideoResult> {
  const startedAt = Date.now()
  let lastObservedVideoId: string | null = previousVideoId

  while (Date.now() - startedAt < timeoutMs) {
    if (page.isClosed()) {
      return {
        nextVideoId: null,
        lastObservedVideoId,
        pageClosed: true,
      }
    }

    try {
      const candidate = await extractCurrentTikTokVideo(page)
      if (candidate.platformVideoId) {
        lastObservedVideoId = candidate.platformVideoId
        if (candidate.platformVideoId !== previousVideoId) {
          return {
            nextVideoId: candidate.platformVideoId,
            lastObservedVideoId,
            pageClosed: false,
          }
        }
      }
    } catch {
      // Keep polling until the timeout expires.
    }

    await page.waitForTimeout(250)
  }

  return {
    nextVideoId: null,
    lastObservedVideoId,
    pageClosed: page.isClosed(),
  }
}

async function findPrimaryNextControl(page: Page): Promise<NextControlCandidate | null> {
  for (const selector of NEXT_VIDEO_BUTTON_SELECTORS) {
    const locator = page.locator(selector).first()

    try {
      if ((await locator.count()) > 0 && (await locator.isVisible())) {
        return {
          locator,
          selector,
        }
      }
    } catch {
      // Try the next selector.
    }
  }

  return findPositionalNextControl(page)
}

async function tryMouseWheel(page: Page) {
  const viewport = page.viewportSize()
  if (viewport) {
    await page.mouse.move(Math.round(viewport.width * 0.75), Math.round(viewport.height * 0.55))
  }

  await page.mouse.wheel(0, 960)
  return 'fallback:mouse-wheel'
}

export function formatAdvanceFailureMessage(previousVideoId: string, result: Pick<AdvanceVideoResult, 'attemptedMethods' | 'failureCode' | 'failureReason' | 'lastObservedVideoId'>) {
  const attempted = result.attemptedMethods.length > 0 ? result.attemptedMethods.join(', ') : 'none'

  switch (result.failureCode) {
    case 'page_closed':
      return `Could not advance automatically from ${previousVideoId} because the browser page closed while navigation was being attempted. Tried: ${attempted}.`
    case 'next_control_not_found':
      return `Could not advance automatically from ${previousVideoId} because no stable next-video control was found. Tried: ${attempted}.`
    case 'next_control_not_clickable':
      return `Could not advance automatically from ${previousVideoId} because the primary next-video control was visible but could not be clicked. Tried: ${attempted}.`
    case 'click_no_video_change': {
      const observed = result.lastObservedVideoId ?? previousVideoId
      return `Could not advance automatically from ${previousVideoId}. The primary next-video action ran, but the visible video remained ${observed}. Tried: ${attempted}.`
    }
    case 'blocked_by_login_overlay':
      return `Could not advance automatically from ${previousVideoId} because a login-required overlay or login gate is blocking playback interaction. Tried: ${attempted}.`
    case 'blocked_by_other_overlay':
      return `Could not advance automatically from ${previousVideoId} because another overlay or dialog is blocking the playback controls. Tried: ${attempted}.`
    case 'not_in_playback_context':
      return `Could not advance automatically from ${previousVideoId} because the current page is not in a usable TikTok playback context. Tried: ${attempted}.`
    case 'navigation_failed':
      return `Could not advance automatically from ${previousVideoId} because fallback navigation did not change the visible video. Tried: ${attempted}.`
    default:
      return result.failureReason ?? `Could not advance automatically from ${previousVideoId}. Tried: ${attempted}.`
  }
}

export function getAdvanceRetryDelayMs(result: Pick<AdvanceVideoResult, 'advanced' | 'failureCode'>) {
  if (result.advanced) {
    return 1100
  }

  switch (result.failureCode) {
    case 'blocked_by_login_overlay':
    case 'blocked_by_other_overlay':
      return 2600
    case 'next_control_not_found':
      return 2200
    case 'page_closed':
      return 200
    case 'not_in_playback_context':
      return 1800
    case 'click_no_video_change':
    case 'next_control_not_clickable':
    case 'navigation_failed':
    default:
      return 1400
  }
}

export async function advanceToNextTikTokVideo(page: Page, previousVideoId: string): Promise<AdvanceVideoResult> {
  if (page.isClosed()) {
    return {
      advanced: false,
      method: null,
      nextVideoId: null,
      attemptedMethods: [],
      failureCode: 'page_closed',
      failureReason: 'The page closed before navigation could start.',
      lastObservedVideoId: previousVideoId,
    }
  }

  const pageState = inferTikTokSessionState(await collectTikTokSessionStateSample(page))
  if (pageState.state === 'login_required' || pageState.state === 'login_blocked' || pageState.state === 'expired') {
    return {
      advanced: false,
      method: null,
      nextVideoId: null,
      attemptedMethods: [],
      failureCode: 'blocked_by_login_overlay',
      failureReason: pageState.message,
      lastObservedVideoId: previousVideoId,
    }
  }

  if (pageState.hasBlockingOverlay) {
    return {
      advanced: false,
      method: null,
      nextVideoId: null,
      attemptedMethods: [],
      failureCode: 'blocked_by_other_overlay',
      failureReason: pageState.message,
      lastObservedVideoId: previousVideoId,
    }
  }

  if (!pageState.canOperatePlayback) {
    return {
      advanced: false,
      method: null,
      nextVideoId: null,
      attemptedMethods: [],
      failureCode: 'not_in_playback_context',
      failureReason: pageState.message,
      lastObservedVideoId: previousVideoId,
    }
  }

  const attemptedMethods: string[] = []
  const primaryControl = await findPrimaryNextControl(page)

  if (primaryControl) {
    attemptedMethods.push(`primary:${primaryControl.selector}`)

    try {
      await primaryControl.locator.scrollIntoViewIfNeeded().catch(() => undefined)
      await primaryControl.locator.click({ timeout: 1500 })
    } catch (error) {
      return {
        advanced: false,
        method: null,
        nextVideoId: null,
        attemptedMethods,
        failureCode: 'next_control_not_clickable',
        failureReason: error instanceof Error ? error.message : 'The visible next control could not be clicked.',
        lastObservedVideoId: previousVideoId,
      }
    }

    const waitResult = await waitForNextVideo(page, previousVideoId)
    if (waitResult.nextVideoId) {
      return {
        advanced: true,
        method: `primary:${primaryControl.selector}`,
        nextVideoId: waitResult.nextVideoId,
        attemptedMethods,
        failureCode: null,
        failureReason: null,
        lastObservedVideoId: waitResult.lastObservedVideoId,
      }
    }

    if (waitResult.pageClosed) {
      return {
        advanced: false,
        method: null,
        nextVideoId: null,
        attemptedMethods,
        failureCode: 'page_closed',
        failureReason: 'The page closed while waiting for the next visible video to appear.',
        lastObservedVideoId: waitResult.lastObservedVideoId,
      }
    }

    return {
      advanced: false,
      method: null,
      nextVideoId: null,
      attemptedMethods,
      failureCode: 'click_no_video_change',
      failureReason: 'The primary next-video control was clicked, but the visible video did not change.',
      lastObservedVideoId: waitResult.lastObservedVideoId,
    }
  }

  const fallbackActions: Array<() => Promise<string>> = [
    () => tryMouseWheel(page),
  ]

  for (const action of fallbackActions) {
    const method = await action()
    attemptedMethods.push(method)
    const waitResult = await waitForNextVideo(page, previousVideoId)

    if (waitResult.nextVideoId) {
      return {
        advanced: true,
        method,
        nextVideoId: waitResult.nextVideoId,
        attemptedMethods,
        failureCode: null,
        failureReason: null,
        lastObservedVideoId: waitResult.lastObservedVideoId,
      }
    }

    if (waitResult.pageClosed) {
      return {
        advanced: false,
        method: null,
        nextVideoId: null,
        attemptedMethods,
        failureCode: 'page_closed',
        failureReason: 'The page closed while waiting for the next visible video to appear.',
        lastObservedVideoId: waitResult.lastObservedVideoId,
      }
    }
  }

  return {
    advanced: false,
    method: null,
    nextVideoId: null,
    attemptedMethods,
    failureCode: 'next_control_not_found',
    failureReason: 'No stable next-video control was found, and fallback navigation did not change the visible video.',
    lastObservedVideoId: previousVideoId,
  }
}
