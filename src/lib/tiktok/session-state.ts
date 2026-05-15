import type { Page } from 'playwright-core'

import type { SessionLoginState, SessionLoginStateDetail } from '@/lib/types'

export interface TikTokSessionStateSample {
  currentUrl: string
  pageText: string
  pageTitle: string
  readyState: string
  hasSearchInput: boolean
  hasSearchResults: boolean
  hasSearchTabs: boolean
  hasPlaybackContainer: boolean
  hasVideoElement: boolean
  hasPasswordInput: boolean
  hasLoginDialog: boolean
  hasBlockingDialog: boolean
  hasNextControl: boolean
  videoReadyState: number | null
  videoPaused: boolean | null
  videoCurrentTime: number | null
  videoDuration: number | null
  videoNetworkState: number | null
  hasVisiblePlayButton: boolean
}

export interface InferredTikTokSessionState {
  state: SessionLoginState
  detail: SessionLoginStateDetail
  pageCategory:
    | 'non_tiktok'
    | 'search_ready'
    | 'playback_ready'
    | 'login_page'
    | 'login_blocked'
    | 'rate_limited'
    | 'restricted'
    | 'page_not_stable'
    | 'navigation_error'
    | 'uncertain'
  message: string
  canOperateSearch: boolean
  canOperatePlayback: boolean
  hasBlockingOverlay: boolean
}

export interface TikTokPlaybackStabilityAssessment {
  ready: boolean
  reason:
    | 'playback_not_ready'
    | 'video_id_missing'
    | 'page_not_complete'
    | 'blocking_overlay'
    | 'video_element_missing'
    | 'video_not_buffered'
    | 'video_paused'
    | 'video_time_stalled'
    | 'ready'
}

function normalize(text: string) {
  return text.toLowerCase()
}

function includesLoginPrompt(text: string) {
  const normalized = normalize(text)
  return (
    normalized.includes('log in') ||
    normalized.includes('login') ||
    normalized.includes('sign in') ||
    normalized.includes('登录') ||
    normalized.includes('使用手机登录') ||
    normalized.includes('电子邮件或用户名') ||
    normalized.includes('phone or email') ||
    normalized.includes('continue with google')
  )
}

function includesRateLimitedPrompt(text: string) {
  const normalized = normalize(text)
  return (
    normalized.includes('too many attempts') ||
    normalized.includes('too many requests') ||
    normalized.includes('too frequently') ||
    normalized.includes('try again later') ||
    normalized.includes('访问太频繁') ||
    normalized.includes('操作太频繁') ||
    normalized.includes('请稍后再试')
  )
}

function includesRestrictedPrompt(text: string) {
  const normalized = normalize(text)
  return (
    normalized.includes('account suspended') ||
    normalized.includes('your account was suspended') ||
    normalized.includes('account disabled') ||
    normalized.includes('account restricted') ||
    normalized.includes('permanently banned') ||
    normalized.includes('violated our community guidelines') ||
    normalized.includes('appeal this decision') ||
    normalized.includes('submit an appeal') ||
    normalized.includes('账号被封禁') ||
    normalized.includes('账号已被封禁') ||
    normalized.includes('账号受限') ||
    normalized.includes('账号已被停用') ||
    normalized.includes('违反社区准则') ||
    normalized.includes('提交申诉')
  )
}

function looksLikeSearchPage(sample: TikTokSessionStateSample) {
  const url = sample.currentUrl.toLowerCase()
  const normalizedTitle = normalize(sample.pageTitle)
  const normalizedText = normalize(sample.pageText)
  const isSearchUrl = url.includes('/search')
  const hasSearchContext =
    sample.hasSearchInput ||
    sample.hasSearchResults ||
    sample.hasSearchTabs ||
    normalizedTitle.includes('搜索') ||
    normalizedTitle.includes('search') ||
    normalizedText.includes('综合') ||
    normalizedText.includes('users') ||
    normalizedText.includes('用户') ||
    normalizedText.includes('视频') ||
    normalizedText.includes('live') ||
    normalizedText.includes('直播')

  return isSearchUrl && hasSearchContext
}

function looksLikePlaybackPage(sample: TikTokSessionStateSample) {
  const url = sample.currentUrl.toLowerCase()
  return url.includes('/video/') && (sample.hasPlaybackContainer || sample.hasVideoElement)
}

function buildResult(
  state: SessionLoginState,
  detail: SessionLoginStateDetail,
  pageCategory: InferredTikTokSessionState['pageCategory'],
  message: string,
  options?: Partial<Pick<InferredTikTokSessionState, 'canOperateSearch' | 'canOperatePlayback' | 'hasBlockingOverlay'>>,
): InferredTikTokSessionState {
  return {
    state,
    detail,
    pageCategory,
    message,
    canOperateSearch: options?.canOperateSearch ?? false,
    canOperatePlayback: options?.canOperatePlayback ?? false,
    hasBlockingOverlay: options?.hasBlockingOverlay ?? false,
  }
}

export function inferTikTokSessionState(sample: TikTokSessionStateSample): InferredTikTokSessionState {
  const url = sample.currentUrl.toLowerCase()
  const text = sample.pageText
  const normalizedTitle = normalize(sample.pageTitle)
  const normalizedText = normalize(text)
  const loginPromptVisible = includesLoginPrompt(text) || sample.hasPasswordInput || sample.hasLoginDialog
  const isSearchPage = looksLikeSearchPage(sample)
  const isPlaybackPage = looksLikePlaybackPage(sample)

  if (!url.includes('tiktok.com')) {
    return buildResult(
      'checking',
      'unknown',
      'non_tiktok',
      'The saved browser window is open, but it is not currently on a TikTok page yet.',
    )
  }

  if (includesRateLimitedPrompt(text)) {
    return buildResult(
      'rate_limited',
      'rate_limited',
      'rate_limited',
      'TikTok is rate-limiting this session right now. Wait before retrying login or task execution.',
      { hasBlockingOverlay: true },
    )
  }

  if (includesRestrictedPrompt(text)) {
    return buildResult(
      'restricted',
      'restricted',
      'restricted',
      'TikTok is showing the account as restricted or suspended. Do not use this session for runs until it is manually confirmed.',
      { hasBlockingOverlay: true },
    )
  }

  if (loginPromptVisible && (isSearchPage || isPlaybackPage || sample.hasBlockingDialog) && !url.includes('/login')) {
    return buildResult(
      'login_blocked',
      'login_blocked',
      'login_blocked',
      'TikTok content is visible, but a login dialog or overlay is blocking interaction in this session.',
      { hasBlockingOverlay: true },
    )
  }

  if (url.includes('/login') || (loginPromptVisible && !isSearchPage && !isPlaybackPage)) {
    return buildResult(
      'login_required',
      'login_required',
      'login_page',
      'TikTok is asking for login before this saved session can be used again.',
      { hasBlockingOverlay: true },
    )
  }

  if (sample.readyState !== 'complete' && !isSearchPage && !isPlaybackPage) {
    return buildResult(
      'checking',
      'page_not_stable',
      'page_not_stable',
      'The TikTok page has not fully stabilized yet. Keep this session open and check again.',
    )
  }

  if (isPlaybackPage) {
    return buildResult(
      'ready',
      'playback_ready',
      'playback_ready',
      sample.hasNextControl
        ? 'A TikTok playback page is open and exposes the expected player controls for collection.'
        : 'A TikTok playback page is open and can be reused, but next-video controls may still need fallback navigation.',
      { canOperatePlayback: true },
    )
  }

  if (isSearchPage && (sample.hasSearchTabs || sample.hasSearchResults || sample.hasVideoElement)) {
    return buildResult(
      'ready',
      'search_ready',
      'search_ready',
      'A logged-in TikTok search page is open and ready for the run to enter playback.',
      { canOperateSearch: true },
    )
  }

  if (normalizedTitle.includes('tiktok') || normalizedText.includes('tiktok')) {
    return buildResult(
      'uncertain',
      'uncertain',
      'uncertain',
      'TikTok is open, but the current page is not clearly usable for search or playback yet.',
    )
  }

  return buildResult(
    'checking',
    'navigation_error',
    'navigation_error',
    'The browser is on TikTok, but the current page does not look like a stable search or playback context.',
  )
}

export function resolvePersistedTikTokSessionState(previousState: SessionLoginState, inferred: InferredTikTokSessionState): InferredTikTokSessionState {
  if ((inferred.state === 'login_required' || inferred.state === 'login_blocked') && previousState === 'ready') {
    return {
      ...inferred,
      state: 'expired',
    }
  }

  return inferred
}

export function assessTikTokPlaybackStability(input: {
  inferredState: InferredTikTokSessionState
  sample: TikTokSessionStateSample
  platformVideoId: string | null
  previousPlaybackSample?: {
    platformVideoId: string | null
    videoCurrentTime: number | null
  } | null
}): TikTokPlaybackStabilityAssessment {
  const { inferredState, sample, platformVideoId } = input

  if (!inferredState.canOperatePlayback) {
    return {
      ready: false,
      reason: 'playback_not_ready',
    }
  }

  if (!platformVideoId) {
    return {
      ready: false,
      reason: 'video_id_missing',
    }
  }

  if (sample.readyState === 'loading') {
    return {
      ready: false,
      reason: 'page_not_complete',
    }
  }

  if (inferredState.hasBlockingOverlay || sample.hasBlockingDialog) {
    return {
      ready: false,
      reason: 'blocking_overlay',
    }
  }

  if (!sample.hasVideoElement) {
    return {
      ready: false,
      reason: 'video_element_missing',
    }
  }

  if (sample.videoReadyState != null && sample.videoReadyState < 2) {
    return {
      ready: false,
      reason: 'video_not_buffered',
    }
  }

  if (sample.videoPaused === true) {
    return {
      ready: false,
      reason: 'video_paused',
    }
  }

  if (
    input.previousPlaybackSample?.platformVideoId === platformVideoId &&
    typeof input.previousPlaybackSample.videoCurrentTime === 'number' &&
    typeof sample.videoCurrentTime === 'number' &&
    Number.isFinite(input.previousPlaybackSample.videoCurrentTime) &&
    Number.isFinite(sample.videoCurrentTime) &&
    Math.abs(input.previousPlaybackSample.videoCurrentTime - sample.videoCurrentTime) < 0.05
  ) {
    return {
      ready: false,
      reason: 'video_time_stalled',
    }
  }

  return {
    ready: true,
    reason: 'ready',
  }
}

async function hasVisibleElement(page: Page, selector: string) {
  const locator = page.locator(selector)
  let count = 0

  try {
    count = await locator.count()
  } catch {
    count = 0
  }

  for (let index = 0; index < count; index += 1) {
    try {
      if (await locator.nth(index).isVisible()) {
        return true
      }
    } catch {
      // continue
    }
  }

  return false
}

interface VisibleDialogInfo {
  text: string
  className: string
}

async function collectVisibleDialogs(page: Page, selector: string): Promise<VisibleDialogInfo[]> {
  const locator = page.locator(selector)
  const values: VisibleDialogInfo[] = []
  let count = 0

  try {
    count = await locator.count()
  } catch {
    count = 0
  }

  for (let index = 0; index < count; index += 1) {
    const candidate = locator.nth(index)

    try {
      if (!(await candidate.isVisible())) {
        continue
      }

      const text = (await candidate.innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
      const className = await candidate.evaluate((element) => {
        const classValue = element.getAttribute('class')
        return typeof classValue === 'string' ? classValue : ''
      }).catch(() => '')

      values.push({ text, className })
    } catch {
      // continue
    }
  }

  return values
}

export function isTikTokBlockingDialogForRun(input: {
  currentUrl: string
  dialogText: string
  className: string
}) {
  const normalizedClassName = input.className.toLowerCase()
  const normalizedText = normalize(input.dialogText)
  const isPlaybackUrl = input.currentUrl.toLowerCase().includes('/video/')

  if (isPlaybackUrl && normalizedClassName.includes('divbrowsermodecontainer')) {
    return false
  }

  if (
    isPlaybackUrl &&
    normalizedText.includes('复制链接') &&
    (normalizedText.includes('评论') || normalizedText.includes('creator videos') || normalizedText.includes('创作者视频'))
  ) {
    return false
  }

  return true
}

export async function collectTikTokSessionStateSample(page: Page): Promise<TikTokSessionStateSample> {
  const currentUrl = page.url()
  const [
    pageText,
    pageTitle,
    readyState,
    hasSearchInput,
    hasSearchResults,
    hasSearchTabs,
    hasPlaybackContainer,
    hasVideoElement,
    hasPasswordInput,
    dialogs,
    hasNextControl,
    videoState,
    hasVisiblePlayButton,
  ] = await Promise.all([
    page.locator('body').innerText().catch(() => ''),
    page.title().catch(() => ''),
    page.evaluate(() => document.readyState).catch(() => 'loading'),
    hasVisibleElement(page, 'input[type="search"], input[name="q"], input[placeholder*="earch"], input[placeholder*="搜索"]'),
    hasVisibleElement(page, 'a[href*="/video/"], [data-e2e="search-video-item"], [data-e2e="search_top-item"]'),
    hasVisibleElement(page, '[role="tab"], [data-e2e="search-tab-video"], nav'),
    hasVisibleElement(page, '[data-e2e="browse-video-player"], [data-e2e="video-player"]'),
    hasVisibleElement(page, 'video'),
    hasVisibleElement(page, 'input[type="password"]'),
    collectVisibleDialogs(page, '[role="dialog"], [aria-modal="true"], .modal, .Modal'),
    hasVisibleElement(page, 'button[data-e2e*="next"], [data-e2e*="next-video"], [data-e2e*="arrow-bottom"], button[aria-label*="Next"], button[aria-label*="next"], button[aria-label*="下一"], button[aria-label*="下一个"]'),
    page
      .evaluate(() => {
        const video = document.querySelector('video')
        if (!video) {
          return null
        }

        return {
          readyState: Number.isFinite(video.readyState) ? video.readyState : null,
          paused: typeof video.paused === 'boolean' ? video.paused : null,
          currentTime: Number.isFinite(video.currentTime) ? video.currentTime : null,
          duration: Number.isFinite(video.duration) ? video.duration : null,
          networkState: Number.isFinite(video.networkState) ? video.networkState : null,
        }
      })
      .catch(() => null),
    hasVisibleElement(page, 'button[aria-label*="Play"], button[aria-label*="play"], button[aria-label*="播放"], [data-e2e*="play"]'),
  ])

  const normalizedDialogs = dialogs.map((value) => ({
    text: value.text.replace(/\s+/g, ' ').trim(),
    className: value.className,
  })).filter((value) => value.text)
  const hasLoginDialog = normalizedDialogs.some((value) => /login|log in|sign in|登录|电子邮件或用户名|使用手机登录/i.test(value.text))
  const hasBlockingDialog = normalizedDialogs.some((value) => isTikTokBlockingDialogForRun({
    currentUrl,
    dialogText: value.text,
    className: value.className,
  }))

  return {
    currentUrl,
    pageText: pageText.slice(0, 5000),
    pageTitle: pageTitle ?? '',
    readyState,
    hasSearchInput,
    hasSearchResults,
    hasSearchTabs,
    hasPlaybackContainer,
    hasVideoElement,
    hasPasswordInput,
    hasLoginDialog,
    hasBlockingDialog,
    hasNextControl,
    videoReadyState: videoState?.readyState ?? null,
    videoPaused: videoState?.paused ?? null,
    videoCurrentTime: videoState?.currentTime ?? null,
    videoDuration: videoState?.duration ?? null,
    videoNetworkState: videoState?.networkState ?? null,
    hasVisiblePlayButton,
  }
}
