import test from 'node:test'
import assert from 'node:assert/strict'

import {
  extractAuthorHandleFromUrl,
  extractVideoIdFromUrl,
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
