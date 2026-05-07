import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { resolveBrowserLaunchTarget } from '@/lib/browser/launch'
import { buildTikTokSearchUrl, getBrowserExecutablePath, getBrowserProfilesRoot } from '@/lib/browser/paths'
import { buildFrameCaptureRelativePath } from '@/lib/tiktok/frame-capture'
import {
  isLikelyTikTokSearchPage,
  resolveTikTokPlaybackHref,
  SEARCH_RESULT_VIDEO_SELECTORS,
} from '@/lib/tiktok/enter-playback'
import {
  formatAdvanceFailureMessage,
  getAdvanceRetryDelayMs,
  NEXT_VIDEO_BUTTON_SELECTORS,
} from '@/lib/tiktok/player-navigation'

describe('buildTikTokSearchUrl', () => {
  it('returns the TikTok home page when no keyword is provided', () => {
    assert.equal(buildTikTokSearchUrl('   '), 'https://www.tiktok.com/')
  })

  it('encodes search keywords into a TikTok search URL', () => {
    assert.equal(
      buildTikTokSearchUrl('pregnancy week 6'),
      'https://www.tiktok.com/search?q=pregnancy%20week%206',
    )
  })
})

describe('getBrowserExecutablePath', () => {
  it('does not return a non-existent executable path from environment overrides', () => {
    const previousChrome = process.env.PLAYWRIGHT_CHROME_EXECUTABLE
    const previousEdge = process.env.PLAYWRIGHT_MSEDGE_EXECUTABLE
    const previousChromium = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    const invalidPath = 'Z:/does-not-exist/chromium.exe'

    process.env.PLAYWRIGHT_CHROME_EXECUTABLE = invalidPath
    process.env.PLAYWRIGHT_MSEDGE_EXECUTABLE = invalidPath
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE = invalidPath

    assert.notEqual(getBrowserExecutablePath('chromium'), invalidPath)

    process.env.PLAYWRIGHT_CHROME_EXECUTABLE = previousChrome
    process.env.PLAYWRIGHT_MSEDGE_EXECUTABLE = previousEdge
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE = previousChromium
  })
})

describe('resolveBrowserLaunchTarget', () => {
  it('prefers Playwright channel launch for Chrome', () => {
    const target = resolveBrowserLaunchTarget('chrome')
    assert.equal(target.channel, 'chrome')
    assert.equal(target.executablePath, null)
  })

  it('prefers Playwright channel launch for Edge', () => {
    const target = resolveBrowserLaunchTarget('msedge')
    assert.equal(target.channel, 'msedge')
    assert.equal(target.executablePath, null)
  })
})

describe('getBrowserProfilesRoot', () => {
  it('prefers an explicit browser profiles root override when configured', () => {
    const previousRoot = process.env.TKCCLTO_BROWSER_PROFILES_ROOT
    process.env.TKCCLTO_BROWSER_PROFILES_ROOT = 'C:/custom/tkcclto-browser-profiles'

    assert.equal(getBrowserProfilesRoot(), 'C:/custom/tkcclto-browser-profiles')

    process.env.TKCCLTO_BROWSER_PROFILES_ROOT = previousRoot
  })

  it('defaults to LOCALAPPDATA on Windows-style environments', () => {
    const previousRoot = process.env.TKCCLTO_BROWSER_PROFILES_ROOT
    const previousLocalAppData = process.env.LOCALAPPDATA
    delete process.env.TKCCLTO_BROWSER_PROFILES_ROOT
    process.env.LOCALAPPDATA = String.raw`C:\Temp\tkcclto-localappdata`

    assert.equal(
      getBrowserProfilesRoot(),
      String.raw`C:\Temp\tkcclto-localappdata\TKCCLTO\browser-profiles`,
    )

    process.env.TKCCLTO_BROWSER_PROFILES_ROOT = previousRoot
    process.env.LOCALAPPDATA = previousLocalAppData
  })
})

describe('buildFrameCaptureRelativePath', () => {
  it('builds a stable relative output path for frame captures', () => {
    assert.equal(
      buildFrameCaptureRelativePath('video-123', 'snapshot-456', 0, 3),
      '.data/frame-captures/video-123/snapshot-456/frame-01-t3s.png',
    )
  })
})

describe('enterTikTokPlayback helpers', () => {
  it('detects a search page before the player url is opened', () => {
    assert.equal(isLikelyTikTokSearchPage('https://www.tiktok.com/search?q=pregnancy'), true)
    assert.equal(isLikelyTikTokSearchPage('https://www.tiktok.com/@demo/video/1234567890?q=pregnancy'), false)
  })

  it('resolves a playable TikTok video href relative to the current page', () => {
    assert.equal(
      resolveTikTokPlaybackHref('/@demo/video/1234567890', 'https://www.tiktok.com/search?q=pregnancy'),
      'https://www.tiktok.com/@demo/video/1234567890',
    )
    assert.equal(resolveTikTokPlaybackHref('/tag/pregnancy', 'https://www.tiktok.com/search?q=pregnancy'), null)
  })

  it('keeps selectors scoped to the dedicated search video-result view', () => {
    assert.equal(SEARCH_RESULT_VIDEO_SELECTORS.some((selector) => selector.includes('data-e2e')), true)
    assert.equal(SEARCH_RESULT_VIDEO_SELECTORS.some((selector) => selector.includes('main')), false)
    assert.equal(SEARCH_RESULT_VIDEO_SELECTORS.every((selector) => selector.includes('search')), true)
  })
})

describe('NEXT_VIDEO_BUTTON_SELECTORS', () => {
  it('keeps both data-e2e and aria-label fallbacks for player navigation', () => {
    assert.equal(NEXT_VIDEO_BUTTON_SELECTORS.some((selector) => selector.includes('data-e2e')), true)
    assert.equal(NEXT_VIDEO_BUTTON_SELECTORS.some((selector) => selector.includes('aria-label')), true)
  })
})

describe('formatAdvanceFailureMessage', () => {
  it('explains when no navigation methods were available', () => {
    assert.match(
      formatAdvanceFailureMessage('123', {
        attemptedMethods: [],
        failureCode: 'next_control_not_found',
        failureReason: null,
        lastObservedVideoId: '123',
      }),
      /next-video control/i,
    )
  })

  it('mentions the last observed video when the page did not advance', () => {
    assert.match(
      formatAdvanceFailureMessage('123', {
        attemptedMethods: ['mouse-wheel', 'keyboard-pagedown'],
        failureCode: 'click_no_video_change',
        failureReason: null,
        lastObservedVideoId: '123',
      }),
      /remained 123/i,
    )
  })
})

describe('getAdvanceRetryDelayMs', () => {
  it('waits longer when no navigation method is available', () => {
    assert.equal(getAdvanceRetryDelayMs({ advanced: false, failureCode: 'next_control_not_found' }), 2200)
  })

  it('slows down slightly after a successful advance to keep playback navigation readable', () => {
    assert.equal(getAdvanceRetryDelayMs({ advanced: true, failureCode: null }), 1100)
  })
})
