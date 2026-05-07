import type { Page } from 'playwright-core'

import type { VideoAccessState } from '@/lib/types'

export interface RawTikTokPageSample {
  currentUrl: string
  canonicalUrl: string | null
  shareUrl: string | null
  pageText: string
  authorHandleText: string | null
  captionText: string | null
  publishTimeText: string | null
  publishTimeDatetime: string | null
  likeText: string | null
  commentText: string | null
  favoriteText: string | null
  shareText: string | null
  viewText: string | null
  videoDurationSeconds: number | null
}

export interface ExtractedTikTokVideoCandidate {
  platformVideoId: string | null
  url: string | null
  authorHandle: string | null
  authorAccountId: string | null
  caption: string | null
  durationSeconds: number | null
  publishTimestamp: string | null
  viewCount: number | null
  likeCount: number | null
  commentCount: number | null
  favoriteCount: number | null
  shareCount: number | null
  accessState: VideoAccessState
  statusReason: string | null
}

function firstNonEmpty(...values: Array<string | null | undefined>) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }

  return null
}

export function extractVideoIdFromUrl(url: string | null | undefined) {
  if (!url) {
    return null
  }

  const match = url.match(/\/video\/(\d+)/i)
  return match ? match[1] : null
}

export function extractAuthorHandleFromUrl(url: string | null | undefined) {
  if (!url) {
    return null
  }

  const match = url.match(/\/@([^/?#]+)/i)
  return match ? match[1] : null
}

export function parseTikTokCountText(value: string | null | undefined) {
  if (!value) {
    return null
  }

  const normalized = value.trim().replace(/[,_\s]/g, '')
  const match = normalized.match(/^(\d+(?:\.\d+)?)([kmb])?$/i)
  if (!match) {
    return null
  }

  const baseValue = Number.parseFloat(match[1])
  if (!Number.isFinite(baseValue)) {
    return null
  }

  const suffix = match[2]?.toLowerCase()
  const multiplier = suffix === 'k' ? 1000 : suffix === 'm' ? 1000000 : suffix === 'b' ? 1000000000 : 1
  return Math.round(baseValue * multiplier)
}

export function normalizeDurationSeconds(value: string | number | null | undefined) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.round(value) : null
  }

  if (!value) {
    return null
  }

  const parts = value
    .trim()
    .split('/')
    .at(-1)
    ?.split(':')
    .map((part) => Number.parseInt(part, 10))

  if (!parts || parts.some((part) => !Number.isFinite(part))) {
    return null
  }

  if (parts.length === 2) {
    return parts[0] * 60 + parts[1]
  }

  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2]
  }

  return null
}

export function normalizeTikTokVideoCandidate(raw: RawTikTokPageSample): ExtractedTikTokVideoCandidate {
  const resolvedUrl = firstNonEmpty(raw.currentUrl, raw.canonicalUrl, raw.shareUrl)
  const platformVideoId = extractVideoIdFromUrl(resolvedUrl)
  const pageText = raw.pageText.toLowerCase()

  let accessState: VideoAccessState = 'active'
  let statusReason: string | null = null

  if (!platformVideoId) {
    if (pageText.includes('log in') || pageText.includes('login') || pageText.includes('登录')) {
      accessState = 'login_required'
      statusReason = 'Login prompt is visible before any video id could be extracted.'
    } else {
      accessState = 'access_failed'
      statusReason = 'No TikTok video id could be extracted from the current page.'
    }
  } else if (pageText.includes('private video') || pageText.includes('视频不可用')) {
    accessState = 'private_or_unavailable'
    statusReason = 'The page text suggests the current video is private or unavailable.'
  }

  return {
    platformVideoId,
    url: resolvedUrl,
    authorHandle: firstNonEmpty(raw.authorHandleText, extractAuthorHandleFromUrl(resolvedUrl)),
    authorAccountId: null,
    caption: firstNonEmpty(raw.captionText),
    durationSeconds: normalizeDurationSeconds(raw.videoDurationSeconds),
    publishTimestamp: firstNonEmpty(raw.publishTimeDatetime),
    viewCount: parseTikTokCountText(raw.viewText),
    likeCount: parseTikTokCountText(raw.likeText),
    commentCount: parseTikTokCountText(raw.commentText),
    favoriteCount: parseTikTokCountText(raw.favoriteText),
    shareCount: parseTikTokCountText(raw.shareText),
    accessState,
    statusReason,
  }
}

export async function extractCurrentTikTokVideo(page: Page) {
  const extractionScript = `(() => {
    const textFromSelectors = (selectors) => {
      for (const selector of selectors) {
        const elements = Array.from(document.querySelectorAll(selector))
        for (const element of elements) {
          const text = element.textContent?.trim()
          if (text) {
            return text
          }
        }
      }

      return null
    }

    const timeElement = document.querySelector('time')
    const shareInput = Array.from(document.querySelectorAll('input')).find((element) => {
      return typeof element.value === 'string' && element.value.includes('tiktok.com/@') && element.value.includes('/video/')
    })
    const videoElement = document.querySelector('video')
    const ogDescription = document.querySelector('meta[property="og:description"]')
    const canonicalLink = document.querySelector('link[rel="canonical"]')

    return {
      currentUrl: window.location.href,
      canonicalUrl: canonicalLink ? canonicalLink.getAttribute('href') : null,
      shareUrl: shareInput ? shareInput.value : null,
      pageText: document.body?.innerText?.slice(0, 4000) ?? '',
      authorHandleText: textFromSelectors([
        '[data-e2e="browse-username"]',
        '[data-e2e="video-author-uniqueid"]',
        'a[href*="/@"]',
      ]),
      captionText: textFromSelectors([
        '[data-e2e="browse-video-desc"]',
        '[data-e2e="video-desc"]',
      ]) ?? (ogDescription ? ogDescription.getAttribute('content') : null),
      publishTimeText: timeElement?.textContent?.trim() ?? null,
      publishTimeDatetime: timeElement ? timeElement.getAttribute('datetime') : null,
      likeText: textFromSelectors(['[data-e2e="like-count"]']),
      commentText: textFromSelectors(['[data-e2e="comment-count"]']),
      favoriteText: textFromSelectors(['[data-e2e="undefined-count"]', '[data-e2e="collect-count"]']),
      shareText: textFromSelectors(['[data-e2e="share-count"]']),
      viewText: textFromSelectors(['[data-e2e="video-views"]', '[data-e2e="browse-view-count"]']),
      videoDurationSeconds:
        videoElement && Number.isFinite(videoElement.duration) && videoElement.duration > 0
          ? Math.round(videoElement.duration)
          : null,
    }
  })()`

  const raw = (await page.evaluate(extractionScript)) as RawTikTokPageSample
  return normalizeTikTokVideoCandidate(raw)
}
