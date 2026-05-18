import test from 'node:test'
import assert from 'node:assert/strict'

import {
  extractAuthorHandleFromUrl,
  extractVideoIdFromUrl,
  normalizeTikTokVisibleMetrics,
  normalizeDurationSeconds,
  normalizeTikTokVideoCandidate,
  parseTikTokCountText,
} from '../src/lib/tiktok/extract-current-video'

test('extractVideoIdFromUrl returns the numeric tiktok video id', () => {
  assert.equal(
    extractVideoIdFromUrl('https://www.tiktok.com/@lindseyteaches/video/7623123456789012345'),
    '7623123456789012345',
  )
})

test('extractAuthorHandleFromUrl returns the handle from a tiktok video url', () => {
  assert.equal(
    extractAuthorHandleFromUrl('https://www.tiktok.com/@quenchyouradventure/video/7623123456789012345'),
    'quenchyouradventure',
  )
})

test('parseTikTokCountText handles raw numbers and suffixed counts', () => {
  assert.equal(parseTikTokCountText('1,414'), 1414)
  assert.equal(parseTikTokCountText('401.1K'), 401100)
  assert.equal(parseTikTokCountText('11.3M'), 11300000)
  assert.equal(parseTikTokCountText('72.1K'), 72100)
  assert.equal(parseTikTokCountText('15.1K'), 15100)
  assert.equal(parseTikTokCountText('7,840'), 7840)
  assert.equal(parseTikTokCountText('7840'), 7840)
  assert.equal(parseTikTokCountText('1.2万'), 12000)
  assert.equal(parseTikTokCountText('评论 (512)'), 512)
})

test('normalizeDurationSeconds supports seconds from hh:mm:ss style labels', () => {
  assert.equal(normalizeDurationSeconds('00:03/04:22'), 262)
  assert.equal(normalizeDurationSeconds('01:02'), 62)
  assert.equal(normalizeDurationSeconds(27.2), 27)
})

test('normalizeTikTokVideoCandidate marks login_required when no video id is visible', () => {
  const candidate = normalizeTikTokVideoCandidate({
    currentUrl: 'https://www.tiktok.com/login',
    canonicalUrl: null,
    shareUrl: null,
    pageText: 'Please log in to continue',
    authorHandleText: null,
    captionText: null,
    publishTimeText: null,
    publishTimeDatetime: null,
    likeText: null,
    commentText: null,
    favoriteText: null,
    shareText: null,
    viewText: null,
    videoDurationSeconds: null,
  })

  assert.equal(candidate.platformVideoId, null)
  assert.equal(candidate.accessState, 'login_required')
})

test('normalizeTikTokVideoCandidate normalizes an active video candidate', () => {
  const candidate = normalizeTikTokVideoCandidate({
    currentUrl: 'https://www.tiktok.com/@lindseyteaches/video/7623123456789012345',
    canonicalUrl: null,
    shareUrl: null,
    pageText: 'How I was feeling at 6 weeks pregnant',
    authorHandleText: 'lindseyteaches',
    captionText: 'Been holding this in my drafts for 10 weeks',
    publishTimeText: '11h ago',
    publishTimeDatetime: '2026-03-31T01:00:00.000Z',
    likeText: '4848',
    commentText: '18',
    favoriteText: '102',
    shareText: '24',
    viewText: '28.6K',
    videoDurationSeconds: 262,
  })

  assert.equal(candidate.platformVideoId, '7623123456789012345')
  assert.equal(candidate.authorHandle, 'lindseyteaches')
  assert.equal(candidate.accessState, 'active')
  assert.equal(candidate.likeCount, 4848)
  assert.equal(candidate.viewCount, 28600)
  assert.equal(candidate.durationSeconds, 262)
})

test('normalizeTikTokVideoCandidate prefers complete share and canonical URLs before current URL', () => {
  const shared = normalizeTikTokVideoCandidate({
    currentUrl: 'https://www.tiktok.com/@short/video/1111111111111111111',
    canonicalUrl: 'https://www.tiktok.com/@canonical/video/2222222222222222222',
    shareUrl: 'https://www.tiktok.com/@shared/video/3333333333333333333',
    pageText: 'video page',
    authorHandleText: null,
    captionText: null,
    publishTimeText: null,
    publishTimeDatetime: null,
    likeText: null,
    commentText: null,
    favoriteText: null,
    shareText: null,
    viewText: null,
    videoDurationSeconds: null,
  })
  const canonical = normalizeTikTokVideoCandidate({
    currentUrl: 'https://www.tiktok.com/@short/video/1111111111111111111',
    canonicalUrl: 'https://www.tiktok.com/@canonical/video/2222222222222222222',
    shareUrl: null,
    pageText: 'video page',
    authorHandleText: null,
    captionText: null,
    publishTimeText: null,
    publishTimeDatetime: null,
    likeText: null,
    commentText: null,
    favoriteText: null,
    shareText: null,
    viewText: null,
    videoDurationSeconds: null,
  })

  assert.equal(shared.url, 'https://www.tiktok.com/@shared/video/3333333333333333333')
  assert.equal(shared.platformVideoId, '3333333333333333333')
  assert.equal(canonical.url, 'https://www.tiktok.com/@canonical/video/2222222222222222222')
  assert.equal(canonical.platformVideoId, '2222222222222222222')
})

test('normalizeTikTokVideoCandidate does not let non-video canonical URLs mask the current video URL', () => {
  const candidate = normalizeTikTokVideoCandidate({
    currentUrl: 'https://www.tiktok.com/@therenos/video/7640213469404384525?q=moms',
    canonicalUrl: 'https://www.tiktok.com/search?q=moms',
    shareUrl: null,
    pageText: 'video page',
    authorHandleText: null,
    captionText: null,
    publishTimeText: null,
    publishTimeDatetime: null,
    likeText: null,
    commentText: null,
    favoriteText: null,
    shareText: null,
    viewText: null,
    videoDurationSeconds: null,
  })

  assert.equal(candidate.platformVideoId, '7640213469404384525')
  assert.equal(candidate.url, 'https://www.tiktok.com/@therenos/video/7640213469404384525?q=moms')
  assert.equal(candidate.accessState, 'active')
})

test('normalizeTikTokVideoCandidate can assemble a canonical source URL from author and video id', () => {
  const candidate = normalizeTikTokVideoCandidate({
    currentUrl: 'https://www.tiktok.com/video/7623123456789012345',
    canonicalUrl: null,
    shareUrl: null,
    pageText: 'video page',
    authorHandleText: '@creator',
    captionText: null,
    publishTimeText: null,
    publishTimeDatetime: null,
    likeText: null,
    commentText: null,
    favoriteText: null,
    shareText: null,
    viewText: null,
    videoDurationSeconds: null,
  })

  assert.equal(candidate.url, 'https://www.tiktok.com/@creator/video/7623123456789012345')
})

test('normalizeTikTokVisibleMetrics parses visible like, comment, and favorite text', () => {
  assert.deepEqual(
    normalizeTikTokVisibleMetrics({
      resolvedUrl: 'https://www.tiktok.com/@creator/video/7623123456789012345',
      likeText: '72.1K',
      commentText: '评论 (512)',
      favoriteText: '7,840',
    }),
    {
      url: 'https://www.tiktok.com/@creator/video/7623123456789012345',
      likeCount: 72100,
      commentCount: 512,
      favoriteCount: 7840,
    },
  )
})

test('normalizeTikTokVisibleMetrics returns only valid TikTok video URLs', () => {
  assert.equal(
    normalizeTikTokVisibleMetrics({
      resolvedUrl: 'https://www.tiktok.com/search?q=moms',
      likeText: '72.1K',
      commentText: '512',
      favoriteText: '7,840',
    }).url,
    null,
  )
  assert.equal(
    normalizeTikTokVisibleMetrics({
      resolvedUrl: 'https://www.tiktok.com/@creator',
      likeText: '72.1K',
      commentText: '512',
      favoriteText: '7,840',
    }).url,
    null,
  )
  assert.equal(
    normalizeTikTokVisibleMetrics({
      resolvedUrl: 'https://www.tiktok.com/@creator/video/7623123456789012345',
      likeText: '72.1K',
      commentText: '512',
      favoriteText: '7,840',
    }).url,
    'https://www.tiktok.com/@creator/video/7623123456789012345',
  )
})

test('normalizeTikTokVisibleMetrics does not guess favorite counts from mixed action-row text', () => {
  assert.deepEqual(
    normalizeTikTokVisibleMetrics({
      resolvedUrl: 'https://www.tiktok.com/@creator/video/7623123456789012345',
      likeText: '72.1K',
      commentText: '评论 (512)',
      favoriteText: '72.1K 512 7840',
    }),
    {
      url: 'https://www.tiktok.com/@creator/video/7623123456789012345',
      likeCount: 72100,
      commentCount: 512,
      favoriteCount: null,
    },
  )
})
