import type { Page } from 'playwright-core'

export const MAX_PLAYBACK_RECOVERY_ATTEMPTS = 3

export type PlaybackRecoveryReason = 'video_paused' | 'video_time_stalled'
export type PlaybackRecoveryMethod = 'play_button' | 'video_center'

export interface PlaybackRecoveryState {
  platformVideoId: string | null
  pausedSamples: number
  stalledSamples: number
  recoveryAttempts: number
  lastCurrentTime: number | null
}

export type PlaybackRecoveryDecision =
  | { action: 'none' }
  | { action: 'wait'; reason: PlaybackRecoveryReason }
  | { action: 'attempt'; reason: PlaybackRecoveryReason; method: PlaybackRecoveryMethod }
  | { action: 'failed'; reason: PlaybackRecoveryReason }

export function createPlaybackRecoveryState(): PlaybackRecoveryState {
  return {
    platformVideoId: null,
    pausedSamples: 0,
    stalledSamples: 0,
    recoveryAttempts: 0,
    lastCurrentTime: null,
  }
}

function isFiniteTime(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function updatePlaybackRecoveryState(
  state: PlaybackRecoveryState,
  observation: {
    platformVideoId: string | null
    videoPaused: boolean | null
    videoCurrentTime: number | null
  },
): { state: PlaybackRecoveryState; reason: PlaybackRecoveryReason | null } {
  if (!observation.platformVideoId) {
    return { state: createPlaybackRecoveryState(), reason: null }
  }

  const isSameVideo = state.platformVideoId === observation.platformVideoId
  const previousCurrentTime = isSameVideo ? state.lastCurrentTime : null
  const pausedSamples = observation.videoPaused === true ? (isSameVideo ? state.pausedSamples : 0) + 1 : 0
  const timeStalled =
    observation.videoPaused !== true &&
    isFiniteTime(previousCurrentTime) &&
    isFiniteTime(observation.videoCurrentTime) &&
    Math.abs(observation.videoCurrentTime - previousCurrentTime) < 0.05
  const stalledSamples = timeStalled ? (isSameVideo ? state.stalledSamples : 0) + 1 : 0

  const nextState = {
    platformVideoId: observation.platformVideoId,
    pausedSamples,
    stalledSamples,
    recoveryAttempts: isSameVideo ? state.recoveryAttempts : 0,
    lastCurrentTime: observation.videoCurrentTime,
  }

  return {
    state: nextState,
    reason: pausedSamples > 0 ? 'video_paused' : stalledSamples > 0 ? 'video_time_stalled' : null,
  }
}

export function markPlaybackRecoveryAttempt(state: PlaybackRecoveryState): PlaybackRecoveryState {
  return {
    ...state,
    recoveryAttempts: state.recoveryAttempts + 1,
  }
}

export function getPlaybackRecoveryDecision(
  state: PlaybackRecoveryState,
  reason: PlaybackRecoveryReason | null,
): PlaybackRecoveryDecision {
  if (!reason) {
    return { action: 'none' }
  }

  const confirmedSamples = reason === 'video_paused' ? state.pausedSamples : state.stalledSamples
  if (confirmedSamples < 2) {
    return { action: 'wait', reason }
  }

  if (state.recoveryAttempts >= MAX_PLAYBACK_RECOVERY_ATTEMPTS) {
    return { action: 'failed', reason }
  }

  return {
    action: 'attempt',
    reason,
    method: state.recoveryAttempts === 0 ? 'play_button' : 'video_center',
  }
}

export function didPlaybackRecover(input: {
  beforeCurrentTime: number | null
  afterCurrentTime: number | null
  afterPaused: boolean | null
}) {
  if (input.afterPaused === false) {
    return true
  }

  return (
    isFiniteTime(input.beforeCurrentTime) &&
    isFiniteTime(input.afterCurrentTime) &&
    input.afterCurrentTime > input.beforeCurrentTime + 0.1
  )
}

async function clickFirstVisible(page: Page, selectors: string[]) {
  for (const selector of selectors) {
    const locator = page.locator(selector)
    const count = await locator.count().catch(() => 0)
    for (let index = 0; index < count; index += 1) {
      const candidate = locator.nth(index)
      if (await candidate.isVisible().catch(() => false)) {
        await candidate.click({ timeout: 1500 }).catch(() => undefined)
        return true
      }
    }
  }

  return false
}

export async function attemptTikTokPlaybackRecovery(page: Page, method: PlaybackRecoveryMethod) {
  if (method === 'play_button') {
    const clicked = await clickFirstVisible(page, [
      'button[aria-label*="Play"]',
      'button[aria-label*="play"]',
      'button[aria-label*="播放"]',
      '[data-e2e*="play"] button',
      '[data-e2e*="play"]',
    ])
    return { method, clicked }
  }

  const video = page.locator('video')
  const count = await video.count().catch(() => 0)
  for (let index = 0; index < count; index += 1) {
    const candidate = video.nth(index)
    if (!(await candidate.isVisible().catch(() => false))) {
      continue
    }

    const box = await candidate.boundingBox().catch(() => null)
    if (!box) {
      continue
    }

    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    return { method, clicked: true }
  }

  return { method, clicked: false }
}
