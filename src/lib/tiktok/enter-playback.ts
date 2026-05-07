import type { Page } from 'playwright-core'

import { extractVideoIdFromUrl } from '@/lib/tiktok/extract-current-video'
import { collectTikTokSessionStateSample, inferTikTokSessionState } from '@/lib/tiktok/session-state'

export const SEARCH_RESULT_VIDEO_SELECTORS = [
  '[data-e2e="search-video-item"] a[href*="/video/"]',
  '[data-e2e="search-video-item"] [href*="/video/"]',
  '[data-e2e="search_video-item"] a[href*="/video/"]',
  '[data-e2e="search_video-item"] [href*="/video/"]',
] as const

export interface EnterPlaybackResult {
  attempted: boolean
  entered: boolean
  method: 'click' | 'goto' | null
  targetUrl: string | null
  failureReason: string | null
}

export function isLikelyTikTokSearchPage(url: string | null | undefined) {
  if (!url) {
    return false
  }

  const normalized = url.toLowerCase()
  return !normalized.includes('/video/') && normalized.includes('/search')
}

function isDedicatedVideoSearchPage(url: string | null | undefined) {
  if (!url) {
    return false
  }

  try {
    const parsed = new URL(url)
    return parsed.hostname.includes('tiktok.com') && parsed.pathname.toLowerCase().startsWith('/search/video')
  } catch {
    return url.toLowerCase().includes('/search/video')
  }
}

function buildDedicatedVideoSearchUrl(currentUrl: string) {
  try {
    const parsed = new URL(currentUrl)
    const keyword = parsed.searchParams.get('q') ?? ''
    const target = new URL('/search/video', parsed.origin)
    if (keyword) {
      target.searchParams.set('q', keyword)
    }
    return target.toString()
  } catch {
    return 'https://www.tiktok.com/search/video'
  }
}

export function resolveTikTokPlaybackHref(href: string | null | undefined, currentUrl: string) {
  if (!href) {
    return null
  }

  try {
    const resolved = new URL(href, currentUrl).toString()
    return extractVideoIdFromUrl(resolved) ? resolved : null
  } catch {
    return null
  }
}

async function waitForPlaybackPage(page: Page, timeoutMs = 8000) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    const currentUrl = page.url()
    if (extractVideoIdFromUrl(currentUrl)) {
      return currentUrl
    }

    await page.waitForTimeout(250)
  }

  return null
}

async function hasVideoResultsContext(page: Page) {
  for (const selector of SEARCH_RESULT_VIDEO_SELECTORS) {
    const locator = page.locator(selector)

    try {
      const count = await locator.count()
      if (count > 0) {
        return true
      }
    } catch {
      // continue
    }
  }

  if (isDedicatedVideoSearchPage(page.url())) {
    const dedicatedRouteVideoCount = await page.locator('a[href*="/video/"]').count().catch(() => 0)
    return dedicatedRouteVideoCount > 0
  }

  return false
}

async function preferVideoTab(page: Page) {
  const videoTabCandidates = [
    'a[href*="/search/video"]',
    '[data-e2e="search-tab-video"]',
    '[role="tab"]:has-text("视频")',
    '[role="tab"]:has-text("Videos")',
    'text=视频',
    'text=Videos',
  ] as const

  for (const selector of videoTabCandidates) {
    const locator = page.locator(selector).first()
    const visible = await locator.isVisible().catch(() => false)
    if (!visible) {
      continue
    }

    try {
      await locator.click({ timeout: 2000 })
      const startedAt = Date.now()
      while (Date.now() - startedAt < 5000) {
        if (await hasVideoResultsContext(page)) {
          return true
        }

        await page.waitForTimeout(250)
      }
    } catch {
      // try the next selector
    }
  }

  const dedicatedVideoSearchUrl = buildDedicatedVideoSearchUrl(page.url())
  try {
    await page.goto(dedicatedVideoSearchUrl, { waitUntil: 'domcontentloaded' })
    const startedAt = Date.now()
    while (Date.now() - startedAt < 8000) {
      if (await hasVideoResultsContext(page)) {
        return true
      }

      await page.waitForTimeout(300)
    }
  } catch {
    // return the final context check below
  }

  return hasVideoResultsContext(page)
}

async function findFirstPlaybackCandidate(page: Page) {
  const selectors =
    isDedicatedVideoSearchPage(page.url())
      ? [...SEARCH_RESULT_VIDEO_SELECTORS, 'a[href*="/video/"]']
      : [...SEARCH_RESULT_VIDEO_SELECTORS]

  for (const selector of selectors) {
    const locator = page.locator(selector)
    let count = 0

    try {
      count = await locator.count()
    } catch {
      count = 0
    }

    for (let index = 0; index < count; index += 1) {
      const candidate = locator.nth(index)

      try {
        await candidate.scrollIntoViewIfNeeded().catch(() => undefined)
        const href = await candidate.getAttribute('href')
        const resolvedHref = resolveTikTokPlaybackHref(href, page.url())
        if (!resolvedHref) {
          continue
        }

        const visible = await candidate.isVisible().catch(() => false)
        return {
          locator: candidate,
          href: resolvedHref,
          visible,
        }
      } catch {
        // continue
      }
    }
  }

  return null
}

export async function enterTikTokPlaybackFromSearch(page: Page): Promise<EnterPlaybackResult> {
  const pageState = inferTikTokSessionState(await collectTikTokSessionStateSample(page))

  if (pageState.state === 'login_required' || pageState.state === 'login_blocked' || pageState.state === 'expired') {
    return {
      attempted: false,
      entered: false,
      method: null,
      targetUrl: null,
      failureReason: pageState.message,
    }
  }

  if (!pageState.canOperateSearch && !isLikelyTikTokSearchPage(page.url())) {
    return {
      attempted: false,
      entered: false,
      method: null,
      targetUrl: null,
      failureReason: 'The current page does not look like a usable TikTok search results page.',
    }
  }

  const videoTabReady = await preferVideoTab(page)
  if (!videoTabReady) {
    return {
      attempted: true,
      entered: false,
      method: null,
      targetUrl: null,
      failureReason: 'The search page never stabilized into the dedicated video-results view, so the run will not enter playback from this context.',
    }
  }

  const candidate = await findFirstPlaybackCandidate(page)
  if (!candidate) {
    return {
      attempted: false,
      entered: false,
      method: null,
      targetUrl: null,
      failureReason: 'No visible video result link with a TikTok video url was found on the search page after switching to the video tab.',
    }
  }

  if (candidate.visible) {
    try {
      await candidate.locator.click({ timeout: 2000 })
      const enteredUrl = await waitForPlaybackPage(page)
      if (enteredUrl) {
        return {
          attempted: true,
          entered: true,
          method: 'click',
          targetUrl: enteredUrl,
          failureReason: null,
        }
      }
    } catch {
      // fallback to direct navigation
    }
  }

  try {
    await page.goto(candidate.href, { waitUntil: 'domcontentloaded' })
    const enteredUrl = await waitForPlaybackPage(page)
    if (enteredUrl) {
      return {
        attempted: true,
        entered: true,
        method: 'goto',
        targetUrl: enteredUrl,
        failureReason: null,
      }
    }
  } catch {
    // handled below
  }

  return {
    attempted: true,
    entered: false,
    method: null,
    targetUrl: candidate.href,
    failureReason: 'A candidate search result was found, but the page did not transition into a playable video view within the wait window.',
  }
}
