import { mkdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

import type { Locator, Page } from 'playwright-core'

import type { FrameCaptureScope, FrameCaptureStatus } from '@/lib/types'

export interface CapturedFrameRecord {
  captureScope: FrameCaptureScope
  frameIndex: number
  requestedSecond: number
  imagePath: string | null
  captureStatus: FrameCaptureStatus
  overlayText: string
  captureMethod: string | null
  captureFailureReason: string | null
}

interface PageContextEvidence {
  author: string | null
  caption: string | null
  likeCount: string | null
  commentCount: string | null
  comments: string[]
}

interface CaptureRect {
  x: number
  y: number
  width: number
  height: number
}

function sanitizePathSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'unknown'
}

function normalizeEvidenceValue(value: string | null | undefined) {
  return (value ?? '').replace(/\s+/g, ' ').trim() || null
}

function dedupeLines(values: string[]) {
  const results: string[] = []

  for (const value of values) {
    const normalized = normalizeEvidenceValue(value)
    if (!normalized) {
      continue
    }

    const key = normalized.toLowerCase()
    if (results.some((existing) => existing.toLowerCase() === key)) {
      continue
    }

    results.push(normalized)
  }

  return results
}

export function summarizePageContextEvidence(input: PageContextEvidence) {
  const lines: string[] = []
  const author = normalizeEvidenceValue(input.author)
  const caption = normalizeEvidenceValue(input.caption)
  const likeCount = normalizeEvidenceValue(input.likeCount)
  const commentCount = normalizeEvidenceValue(input.commentCount)
  const comments = dedupeLines(input.comments).slice(0, 2)

  if (author) {
    lines.push(`author: ${author}`)
  }

  if (caption) {
    lines.push(`caption: ${caption}`)
  }

  if (likeCount) {
    lines.push(`likes: ${likeCount}`)
  }

  if (commentCount) {
    lines.push(`comments: ${commentCount}`)
  }

  if (comments.length) {
    lines.push(`top comments: ${comments.join(' | ')}`)
  }

  return lines.join(' ; ') || 'none'
}

export function computePaddedBoundingClip(
  rects: CaptureRect[],
  viewport: { width: number; height: number } | null | undefined,
  padding = 24,
) {
  if (!rects.length) {
    return null
  }

  const minX = Math.min(...rects.map((rect) => rect.x))
  const minY = Math.min(...rects.map((rect) => rect.y))
  const maxX = Math.max(...rects.map((rect) => rect.x + rect.width))
  const maxY = Math.max(...rects.map((rect) => rect.y + rect.height))

  const viewportWidth = viewport?.width ?? Number.POSITIVE_INFINITY
  const viewportHeight = viewport?.height ?? Number.POSITIVE_INFINITY

  const x = Math.max(0, minX - padding)
  const y = Math.max(0, minY - padding)
  const width = Math.max(1, Math.min(viewportWidth - x, maxX - minX + padding * 2))
  const height = Math.max(1, Math.min(viewportHeight - y, maxY - minY + padding * 2))

  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    return null
  }

  return { x, y, width, height }
}
export function isMeaningfulPageContextClip(
  clip: CaptureRect | null,
  viewport: { width: number; height: number } | null | undefined,
) {
  if (!clip) {
    return false
  }
  const viewportWidth = viewport?.width ?? 0
  const viewportHeight = viewport?.height ?? 0
  const minimumWidth = viewportWidth > 0 ? Math.min(420, Math.max(220, Math.round(viewportWidth * 0.18))) : 220
  const minimumHeight = viewportHeight > 0 ? Math.min(320, Math.max(140, Math.round(viewportHeight * 0.14))) : 140
  return clip.width >= minimumWidth && clip.height >= minimumHeight
}

export function buildFrameCaptureRelativePath(
  videoId: string,
  snapshotId: string,
  frameIndex: number,
  requestedSecond: number,
) {
  const safeVideoId = sanitizePathSegment(videoId)
  const safeSnapshotId = sanitizePathSegment(snapshotId)
  return `.data/frame-captures/${safeVideoId}/${safeSnapshotId}/frame-${String(frameIndex + 1).padStart(2, '0')}-t${requestedSecond}s.png`
}

export function buildPageContextCaptureRelativePath(videoId: string, snapshotId: string) {
  const safeVideoId = sanitizePathSegment(videoId)
  const safeSnapshotId = sanitizePathSegment(snapshotId)
  return `.data/frame-captures/${safeVideoId}/${safeSnapshotId}/page-context.png`
}

function getCaptureAbsolutePath(relativePath: string) {
  const absolutePath = join(process.cwd(), relativePath)
  mkdirSync(dirname(absolutePath), { recursive: true })

  return {
    absolutePath,
    relativePath: relative(process.cwd(), absolutePath).replace(/\\/g, '/'),
  }
}

function getFrameCaptureAbsolutePath(
  videoId: string,
  snapshotId: string,
  frameIndex: number,
  requestedSecond: number,
) {
  return getCaptureAbsolutePath(buildFrameCaptureRelativePath(videoId, snapshotId, frameIndex, requestedSecond))
}

function getPageContextCaptureAbsolutePath(videoId: string, snapshotId: string) {
  return getCaptureAbsolutePath(buildPageContextCaptureRelativePath(videoId, snapshotId))
}

function getPlayerCaptureSelectors() {
  return ['[data-e2e="browse-video-player"]', '[data-e2e="video-player"]', 'video']
}

async function getPageContextClip(page: Page) {
  const selectors = [
    { selector: '[data-e2e="browse-username"]', limit: 1 },
    { selector: '[data-e2e="video-author-uniqueid"]', limit: 1 },
    { selector: '[data-e2e="browse-video-desc"]', limit: 1 },
    { selector: '[data-e2e="video-desc"]', limit: 1 },
    { selector: '[data-e2e="browse-like-count"]', limit: 1 },
    { selector: '[data-e2e="browse-comment-count"]', limit: 1 },
    { selector: '[data-e2e="comment-level-1"]', limit: 2 },
    { selector: '[data-e2e="comment-item"]', limit: 2 },
  ]

  const rects: CaptureRect[] = []
  for (const { selector, limit } of selectors) {
    const locator = page.locator(selector)
    let count = 0

    try {
      count = await locator.count()
    } catch {
      count = 0
    }

    for (let index = 0; index < Math.min(count, limit); index += 1) {
      try {
        const element = locator.nth(index)
        if (!(await element.isVisible())) {
          continue
        }

        const box = await element.boundingBox()
        if (!box || box.width < 8 || box.height < 8) {
          continue
        }

        rects.push({
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        })
      } catch {
        // Continue with the remaining candidates.
      }
    }
  }

  const clip = computePaddedBoundingClip(rects, page.viewportSize())
  if (!isMeaningfulPageContextClip(clip, page.viewportSize())) {
    return null
  }

  return clip
}

async function capturePageImageWithFallback(page: Page, absolutePath: string) {
  const failures: string[] = []

  try {
    await page.bringToFront()
  } catch {
    // Some attached browser contexts do not support bringToFront.
  }

  const clip = await getPageContextClip(page)

  if (clip) {
    try {
      await page.screenshot({ path: absolutePath, type: 'png', clip, animations: 'disabled' })
      return {
        imageSaved: true,
        method: 'page-context-clip',
        failureReason: null,
      }
    } catch (error) {
      failures.push(`page-context-clip:${formatCaptureError(error)}`)
    }
  } else {
    failures.push('page-context-clip:no-visible-evidence-region')
  }

  try {
    await page.screenshot({ path: absolutePath, type: 'png', animations: 'disabled' })
    return {
      imageSaved: true,
      method: 'page-screenshot',
      failureReason: null,
    }
  } catch (error) {
    failures.push(`page-screenshot:${formatCaptureError(error)}`)
  }

  try {
    await page.locator('body').first().screenshot({ path: absolutePath, type: 'png', animations: 'disabled' })
    return {
      imageSaved: true,
      method: 'body-screenshot',
      failureReason: null,
    }
  } catch (error) {
    failures.push(`body-screenshot:${formatCaptureError(error)}`)
  }

  return {
    imageSaved: false,
    method: null,
    failureReason: summarizeCaptureFailures(failures),
  }
}

interface VisibleCaptureCandidate {
  locator: Locator
  selector: string
  index: number
  box: CaptureRect | null
  area: number
}


function classifyFallbackStatus(
  imageSaved: boolean,
  method: string | null,
): FrameCaptureStatus {
  if (!imageSaved) {
    return 'failed'
  }

  if (!method) {
    return 'success_with_fallback'
  }

  if (method.includes('page-screenshot') || method.includes('body-screenshot') || method.includes('page-clip')) {
    return 'success_with_fallback'
  }

  return 'success'
}

async function resolveCaptureFailureStatus(page: Page, failureReason: string | null): Promise<FrameCaptureStatus> {
  try {
    const bodyText = await page.locator('body').innerText({ timeout: 500 }).catch(() => '')
    const normalized = bodyText.toLowerCase()
    if (normalized.includes('log in') || normalized.includes('登录') || normalized.includes('sign in')) {
      return 'blocked_by_overlay'
    }

    if (normalized.includes('too many requests') || normalized.includes('访问太频繁')) {
      return 'blocked_by_overlay'
    }
  } catch {
    // ignore state probing failures
  }

  if ((failureReason ?? '').includes('no-visible') || (failureReason ?? '').includes('region')) {
    return 'region_not_found'
  }

  if ((failureReason ?? '').includes('not-visible') || (failureReason ?? '').includes('stable')) {
    return 'page_not_stable'
  }

  return 'failed'
}

function formatCaptureError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? 'unknown-capture-error')
  return message.replace(/\s+/g, ' ').trim().slice(0, 160) || 'unknown-capture-error'
}

export function summarizeCaptureFailures(failures: string[]) {
  const uniqueFailures = Array.from(
    new Set(
      failures
        .map((failure) => failure.trim())
        .filter(Boolean),
    ),
  )

  if (uniqueFailures.length === 0) {
    return null
  }

  return uniqueFailures.join(' | ').slice(0, 480)
}

async function listVisibleCaptureCandidates(page: Page) {
  const candidates: VisibleCaptureCandidate[] = []

  for (const selector of getPlayerCaptureSelectors()) {
    const locator = page.locator(selector)
    let count = 0

    try {
      count = await locator.count()
    } catch {
      count = 0
    }

    for (let index = 0; index < Math.min(count, 4); index += 1) {
      const candidate = locator.nth(index)

      try {
        if (!(await candidate.isVisible())) {
          continue
        }

        const box = await candidate.boundingBox()
        if (!box || box.width < 8 || box.height < 8) {
          continue
        }

        candidates.push({
          locator: candidate,
          selector,
          index,
          box: {
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
          },
          area: box.width * box.height,
        })
      } catch {
        // Continue with the remaining candidates.
      }
    }
  }

  return candidates.sort((left, right) => right.area - left.area)
}

async function captureLocatorImageWithFallback(page: Page, absolutePath: string) {
  const failures: string[] = []

  try {
    await page.bringToFront()
  } catch {
    // Some attached browser contexts do not support bringToFront.
  }

  const candidates = await listVisibleCaptureCandidates(page)

  if (candidates.length === 0) {
    return {
      imageSaved: false,
      method: null,
      failureReason: 'no-visible-capture-candidates',
    }
  }

  for (const candidate of candidates) {
    const candidateLabel = `${candidate.selector}[${candidate.index}]`

    try {
      await candidate.locator.scrollIntoViewIfNeeded()
      await page.waitForTimeout(90)
    } catch (error) {
      failures.push(`scroll:${candidateLabel}:${formatCaptureError(error)}`)
    }

    try {
      await candidate.locator.screenshot({ path: absolutePath, type: 'png', animations: 'disabled' })
      return {
        imageSaved: true,
        method: `locator-screenshot:${candidateLabel}`,
        failureReason: null,
      }
    } catch (error) {
      failures.push(`locator-screenshot:${candidateLabel}:${formatCaptureError(error)}`)
    }

    try {
      const clip = {
        x: Math.max(candidate.box?.x ?? 0, 0),
        y: Math.max(candidate.box?.y ?? 0, 0),
        width: Math.max(candidate.box?.width ?? 0, 1),
        height: Math.max(candidate.box?.height ?? 0, 1),
      }

      await page.screenshot({ path: absolutePath, type: 'png', clip, animations: 'disabled' })
      return {
        imageSaved: true,
        method: `page-clip:${candidateLabel}`,
        failureReason: null,
      }
    } catch (error) {
      failures.push(`page-clip:${candidateLabel}:${formatCaptureError(error)}`)
    }
  }

  return {
    imageSaved: false,
    method: null,
    failureReason: summarizeCaptureFailures(failures),
  }
}

async function getPreferredCaptureLocator(page: Page): Promise<Locator> {
  const candidates = await listVisibleCaptureCandidates(page)
  if (candidates.length > 0) {
    return candidates[0].locator
  }

  return page.locator('video').first()
}

async function pauseAndSeekVideo(page: Page, requestedSecond: number) {
  return page.locator('video').first().evaluate(async (node, rawTarget) => {
    const video = node as HTMLVideoElement
    const targetSecond = Math.max(0, Number(rawTarget) || 0)

    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      return targetSecond
    }

    const boundedTarget = Math.min(targetSecond, Math.max(video.duration - 0.25, 0))

    try {
      video.pause()
    } catch {
      // ignore pause failures
    }

    if (Math.abs(video.currentTime - boundedTarget) < 0.15) {
      return Math.round(boundedTarget)
    }

    try {
      video.currentTime = boundedTarget
    } catch {
      return Math.round(targetSecond)
    }

    await new Promise((resolve) => window.setTimeout(resolve, 260))

    return Math.round(Number.isFinite(video.currentTime) ? video.currentTime : boundedTarget)
  }, requestedSecond)
}

async function extractOverlayTextHint(page: Page) {
  const text = await page.evaluate(() => {
    const video = document.querySelector('video') as HTMLVideoElement | null
    if (video) {
      const cues = Array.from(video.textTracks).flatMap((track) =>
        Array.from(track.activeCues ?? []).map((cue) => {
          const textCue = cue as TextTrackCue & { text?: string }
          return typeof textCue.text === 'string' ? textCue.text.trim() : ''
        }),
      )
      const joinedCues = cues.filter(Boolean).join(' ').trim()
      if (joinedCues) {
        return joinedCues
      }
    }

    const containers = [
      document.querySelector('[data-e2e="browse-video-player"]'),
      document.querySelector('[data-e2e="video-player"]'),
    ].filter(Boolean) as Element[]

    for (const container of containers) {
      const text = Array.from(container.querySelectorAll('[aria-live], [role="presentation"] span, span, p'))
        .map((element) => element.textContent?.trim() ?? '')
        .filter((value) => value && value.length <= 160)
        .join(' ')
        .trim()

      if (text) {
        return text
      }
    }

    return null
  })

  return text && text.trim() ? text.trim() : 'none'
}

async function extractPageContextTextHint(page: Page) {
  const evidence = await page.evaluate(() => {
    const readFirst = (selectors: string[]) => {
      for (const selector of selectors) {
        for (const element of Array.from(document.querySelectorAll(selector))) {
          const value = element.textContent?.replace(/\s+/g, ' ').trim() ?? ''
          if (value) {
            return value
          }
        }
      }

      return null
    }

    const readMany = (selectors: string[], limit: number) => {
      const lines: string[] = []
      for (const selector of selectors) {
        for (const element of Array.from(document.querySelectorAll(selector))) {
          const value = element.textContent?.replace(/\s+/g, ' ').trim() ?? ''
          if (!value || value.length > 220) {
            continue
          }

          lines.push(value)
          if (lines.length >= limit) {
            return lines
          }
        }
      }

      return lines
    }

    return {
      author: readFirst(['[data-e2e="browse-username"]', '[data-e2e="video-author-uniqueid"]']),
      caption: readFirst(['[data-e2e="browse-video-desc"]', '[data-e2e="video-desc"]']),
      likeCount: readFirst(['[data-e2e="browse-like-count"]']),
      commentCount: readFirst(['[data-e2e="browse-comment-count"]']),
      comments: readMany(['[data-e2e="comment-level-1"]', '[data-e2e="comment-item"]'], 2),
    }
  })

  return summarizePageContextEvidence(evidence)
}

export async function capturePageContext(options: {
  page: Page
  videoId: string
  snapshotId: string
}): Promise<CapturedFrameRecord> {
  const outputPath = getPageContextCaptureAbsolutePath(options.videoId, options.snapshotId)
  const overlayText = await extractPageContextTextHint(options.page).catch(() => 'none')
  const captureResult = await capturePageImageWithFallback(options.page, outputPath.absolutePath)

  return {
    captureScope: 'page_context' as const,
    frameIndex: 0,
    requestedSecond: 0,
    imagePath: captureResult.imageSaved ? outputPath.relativePath : null,
    captureStatus: captureResult.imageSaved
      ? classifyFallbackStatus(captureResult.imageSaved, captureResult.method)
      : await resolveCaptureFailureStatus(options.page, captureResult.failureReason),
    overlayText,
    captureMethod: captureResult.method,
    captureFailureReason: captureResult.failureReason,
  }
}

export async function captureKeyFrames(options: {
  page: Page
  videoId: string
  snapshotId: string
  frameTimestamps: number[]
}): Promise<CapturedFrameRecord[]> {
  const videoLocator = await getPreferredCaptureLocator(options.page)
  const frames: CapturedFrameRecord[] = []

  try {
    await videoLocator.waitFor({ state: 'visible', timeout: 5000 })
  } catch (error) {
    const failureReason = `video-not-visible:${formatCaptureError(error)}`
    return options.frameTimestamps.map((requestedSecond, index) => ({
      captureScope: 'video_frame' as const,
      frameIndex: index,
      requestedSecond,
      imagePath: null,
      captureStatus: 'page_not_stable',
      overlayText: 'none',
      captureMethod: null,
      captureFailureReason: failureReason,
    }))
  }

  for (const [index, requestedSecond] of options.frameTimestamps.entries()) {
    let overlayText = 'none'
    let actualSecond = requestedSecond
    try {
      actualSecond = await pauseAndSeekVideo(options.page, requestedSecond)
      await options.page.waitForTimeout(180)
      overlayText = await extractOverlayTextHint(options.page)
      const outputPath = getFrameCaptureAbsolutePath(
        options.videoId,
        options.snapshotId,
        index,
        actualSecond,
      )

      const captureResult = await captureLocatorImageWithFallback(options.page, outputPath.absolutePath)

      frames.push({
        captureScope: 'video_frame',
        frameIndex: index,
        requestedSecond: actualSecond,
        imagePath: captureResult.imageSaved ? outputPath.relativePath : null,
        captureStatus: captureResult.imageSaved
          ? classifyFallbackStatus(captureResult.imageSaved, captureResult.method)
          : await resolveCaptureFailureStatus(options.page, captureResult.failureReason),
        overlayText,
        captureMethod: captureResult.method,
        captureFailureReason: captureResult.failureReason,
      })
    } catch (error) {
      frames.push({
        captureScope: 'video_frame',
        frameIndex: index,
        requestedSecond: actualSecond,
        imagePath: null,
        captureStatus: await resolveCaptureFailureStatus(options.page, `frame-capture-error:${formatCaptureError(error)}`),
        overlayText,
        captureMethod: null,
        captureFailureReason: `frame-capture-error:${formatCaptureError(error)}`,
      })
    }
  }

  return frames
}






