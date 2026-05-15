import { it } from 'node:test'
import assert from 'node:assert/strict'

import {
  assessTikTokPlaybackStability,
  inferTikTokSessionState,
  isTikTokBlockingDialogForRun,
  resolvePersistedTikTokSessionState,
  type TikTokSessionStateSample,
} from '@/lib/tiktok/session-state'

function buildSample(overrides: Partial<TikTokSessionStateSample>): TikTokSessionStateSample {
  return {
    currentUrl: 'https://www.tiktok.com/',
    pageText: '',
    pageTitle: 'TikTok',
    readyState: 'complete',
    hasSearchInput: false,
    hasSearchResults: false,
    hasSearchTabs: false,
    hasPlaybackContainer: false,
    hasVideoElement: false,
    hasPasswordInput: false,
    hasLoginDialog: false,
    hasBlockingDialog: false,
    hasNextControl: false,
    videoReadyState: null,
    videoPaused: null,
    videoCurrentTime: null,
    videoDuration: null,
    videoNetworkState: null,
    hasVisiblePlayButton: false,
    ...overrides,
  }
}

it('marks a login page as login_required', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/login/phone-or-email/email',
    pageText: '登录 电子邮件或用户名',
    pageTitle: '登录 | TikTok',
    hasPasswordInput: true,
    hasLoginDialog: true,
    hasBlockingDialog: true,
  }))

  assert.equal(result.state, 'login_required')
  assert.equal(result.detail, 'login_required')
})

it('marks a login overlay on top of search content as login_blocked', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/search?q=pregnancy',
    pageText: 'pregnancy 登录 电子邮件或用户名',
    pageTitle: '在 TikTok 上搜索 pregnancy',
    hasSearchInput: true,
    hasSearchResults: true,
    hasSearchTabs: true,
    hasPasswordInput: true,
    hasLoginDialog: true,
    hasBlockingDialog: true,
  }))

  assert.equal(result.state, 'login_blocked')
  assert.equal(result.detail, 'login_blocked')
  assert.equal(result.hasBlockingOverlay, true)
})

it('marks a rate-limited login prompt distinctly', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/login/phone-or-email/email',
    pageText: '登录 访问太频繁，请稍后再试',
    pageTitle: '登录 | TikTok',
    hasPasswordInput: true,
    hasLoginDialog: true,
    hasBlockingDialog: true,
  }))

  assert.equal(result.state, 'rate_limited')
})

it('marks a restricted account prompt distinctly', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/',
    pageText: 'Your account was suspended because it violated our community guidelines. Appeal this decision.',
  }))

  assert.equal(result.state, 'restricted')
})

it('marks a playback page as ready with playback detail', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/@demo/video/1234567890',
    pageText: 'TikTok demo',
    hasPlaybackContainer: true,
    hasVideoElement: true,
    hasNextControl: true,
    videoReadyState: 4,
    videoPaused: false,
    videoCurrentTime: 3,
    videoDuration: 20,
    videoNetworkState: 1,
  }))

  assert.equal(result.state, 'ready')
  assert.equal(result.detail, 'playback_ready')
  assert.equal(result.canOperatePlayback, true)
})

it('marks a search page as ready with search detail', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/search?q=pregnancy',
    pageText: 'pregnancy Why baby moves',
    pageTitle: '在 TikTok 上搜索 pregnancy',
    hasSearchInput: true,
    hasSearchResults: true,
    hasSearchTabs: true,
  }))

  assert.equal(result.state, 'ready')
  assert.equal(result.detail, 'search_ready')
  assert.equal(result.canOperateSearch, true)
})

it('marks a real search page as ready even when the search input is not currently detectable', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/search?q=pregnancy',
    pageText: 'TikTok pregnancy 综合 用户 视频 直播 lorensrosko 11 小时前',
    pageTitle: '在 TikTok 上查找 pregnancy | TikTok 搜索',
    hasSearchResults: true,
    hasVideoElement: true,
  }))

  assert.equal(result.state, 'ready')
  assert.equal(result.detail, 'search_ready')
  assert.equal(result.canOperateSearch, true)
})

it('marks a generic non-tiktok page as checking', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://example.com',
    pageText: 'Example Domain',
    pageTitle: 'Example Domain',
  }))

  assert.equal(result.state, 'checking')
})

it('upgrades a previously ready session into expired when login is required again', () => {
  const inferred = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/login/phone-or-email/email',
    pageText: '登录 电子邮件或用户名',
    pageTitle: '登录 | TikTok',
    hasPasswordInput: true,
    hasLoginDialog: true,
    hasBlockingDialog: true,
  }))

  const persisted = resolvePersistedTikTokSessionState('ready', inferred)
  assert.equal(persisted.state, 'expired')
  assert.equal(persisted.detail, 'login_required')
})

it('does not mark the TikTok homepage as a reusable search context', () => {
  const result = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/',
    pageText: 'TikTok 推荐 探索 pregnancy',
    hasSearchInput: true,
    hasSearchResults: true,
    hasSearchTabs: true,
  }))

  assert.notEqual(result.detail, 'search_ready')
  assert.equal(result.canOperateSearch, false)
})

it('requires playback readiness, a stable video id, and buffered video before advancing', () => {
  const inferred = inferTikTokSessionState(buildSample({
    currentUrl: 'https://www.tiktok.com/@demo/video/1234567890',
    hasPlaybackContainer: true,
    hasVideoElement: true,
    hasNextControl: true,
    videoReadyState: 4,
  }))

  assert.deepEqual(
    assessTikTokPlaybackStability({
      inferredState: inferred,
      sample: buildSample({
        currentUrl: 'https://www.tiktok.com/@demo/video/1234567890',
        hasPlaybackContainer: true,
        hasVideoElement: true,
        hasNextControl: true,
        videoReadyState: 4,
        videoPaused: false,
        videoCurrentTime: 3,
        videoDuration: 20,
        videoNetworkState: 1,
      }),
      platformVideoId: '1234567890',
    }),
    { ready: true, reason: 'ready' },
  )

  assert.deepEqual(
    assessTikTokPlaybackStability({
      inferredState: inferred,
      sample: buildSample({
        currentUrl: 'https://www.tiktok.com/@demo/video/1234567890',
        hasPlaybackContainer: true,
        hasVideoElement: true,
        hasNextControl: true,
        videoReadyState: 1,
        videoPaused: false,
        videoCurrentTime: 3,
        videoDuration: 20,
        videoNetworkState: 1,
      }),
      platformVideoId: '1234567890',
    }),
    { ready: false, reason: 'video_not_buffered' },
  )
})

it('allows playback stability when a SPA playback page is interactive and the video is buffered', () => {
  const sample = buildSample({
    currentUrl: 'https://www.tiktok.com/@demo/video/1234567890',
    readyState: 'interactive',
    hasPlaybackContainer: true,
    hasVideoElement: true,
    hasNextControl: true,
    videoReadyState: 4,
    videoPaused: false,
    videoCurrentTime: 3,
    videoDuration: 20,
    videoNetworkState: 1,
  })
  const inferred = inferTikTokSessionState(sample)

  assert.deepEqual(
    assessTikTokPlaybackStability({
      inferredState: inferred,
      sample,
      platformVideoId: '1234567890',
    }),
    { ready: true, reason: 'ready' },
  )
})

it('marks a paused playback video as video_paused even when it is buffered', () => {
  const sample = buildSample({
    currentUrl: 'https://www.tiktok.com/@demo/video/1234567890',
    readyState: 'complete',
    hasPlaybackContainer: true,
    hasVideoElement: true,
    hasNextControl: true,
    videoReadyState: 4,
    videoPaused: true,
    videoCurrentTime: 8,
    videoDuration: 20,
    videoNetworkState: 1,
    hasVisiblePlayButton: true,
  })
  const inferred = inferTikTokSessionState(sample)

  assert.deepEqual(
    assessTikTokPlaybackStability({
      inferredState: inferred,
      sample,
      platformVideoId: '1234567890',
    }),
    { ready: false, reason: 'video_paused' },
  )
})

it('marks playback as video_time_stalled when the same video time is observed consecutively', () => {
  const sample = buildSample({
    currentUrl: 'https://www.tiktok.com/@demo/video/1234567890',
    readyState: 'complete',
    hasPlaybackContainer: true,
    hasVideoElement: true,
    hasNextControl: true,
    videoReadyState: 4,
    videoPaused: false,
    videoCurrentTime: 8,
    videoDuration: 20,
    videoNetworkState: 1,
  })
  const inferred = inferTikTokSessionState(sample)

  assert.deepEqual(
    assessTikTokPlaybackStability({
      inferredState: inferred,
      sample,
      platformVideoId: '1234567890',
      previousPlaybackSample: {
        platformVideoId: '1234567890',
        videoCurrentTime: 8,
      },
    }),
    { ready: false, reason: 'video_time_stalled' },
  )
})

it('does not treat TikTok browser-mode playback dialog as a blocking overlay', () => {
  assert.equal(
    isTikTokBlockingDialogForRun({
      currentUrl: 'https://www.tiktok.com/@demo/video/1234567890?q=pregnancy',
      className: 'css-1feogwh-5e6d46e3--DivBrowserModeContainer e1hfi39w0',
      dialogText: '00:15/00:28 demo Demo User 复制链接 评论 (32) 创作者视频',
    }),
    false,
  )
})

it('keeps non-playback dialogs blocking so real overlays still stop the run', () => {
  assert.equal(
    isTikTokBlockingDialogForRun({
      currentUrl: 'https://www.tiktok.com/@demo/video/1234567890?q=pregnancy',
      className: 'keyboard-shortcut-modal',
      dialogText: '键盘快捷键介绍 观看下一个视频',
    }),
    true,
  )
})
