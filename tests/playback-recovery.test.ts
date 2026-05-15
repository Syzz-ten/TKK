import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  MAX_PLAYBACK_RECOVERY_ATTEMPTS,
  getPlaybackRecoveryDecision,
  markPlaybackRecoveryAttempt,
  updatePlaybackRecoveryState,
  type PlaybackRecoveryState,
} from '../src/lib/tiktok/playback-recovery'

function emptyState(): PlaybackRecoveryState {
  return {
    platformVideoId: null,
    pausedSamples: 0,
    stalledSamples: 0,
    recoveryAttempts: 0,
    lastCurrentTime: null,
  }
}

describe('playback recovery state machine', () => {
  it('waits on the first paused observation and does not click immediately', () => {
    const observed = updatePlaybackRecoveryState(emptyState(), {
      platformVideoId: 'video-1',
      videoPaused: true,
      videoCurrentTime: 4,
    })
    const decision = getPlaybackRecoveryDecision(observed.state, observed.reason)

    assert.equal(observed.reason, 'video_paused')
    assert.deepEqual(decision, { action: 'wait', reason: 'video_paused' })
  })

  it('tries the explicit play button before falling back to video center clicks', () => {
    const first = updatePlaybackRecoveryState(emptyState(), {
      platformVideoId: 'video-1',
      videoPaused: true,
      videoCurrentTime: 4,
    })
    const second = updatePlaybackRecoveryState(first.state, {
      platformVideoId: 'video-1',
      videoPaused: true,
      videoCurrentTime: 4,
    })

    const firstAttempt = getPlaybackRecoveryDecision(second.state, second.reason)
    assert.deepEqual(firstAttempt, { action: 'attempt', reason: 'video_paused', method: 'play_button' })

    const afterFirstAttempt = markPlaybackRecoveryAttempt(second.state)
    const secondAttempt = getPlaybackRecoveryDecision(afterFirstAttempt, second.reason)
    assert.deepEqual(secondAttempt, { action: 'attempt', reason: 'video_paused', method: 'video_center' })
  })

  it('limits recovery to two or three attempts and then fails with an independent video bucket', () => {
    const state: PlaybackRecoveryState = {
      ...emptyState(),
      platformVideoId: 'video-1',
      pausedSamples: 3,
      recoveryAttempts: MAX_PLAYBACK_RECOVERY_ATTEMPTS,
      lastCurrentTime: 4,
    }

    assert.deepEqual(getPlaybackRecoveryDecision(state, 'video_paused'), {
      action: 'failed',
      reason: 'video_paused',
    })
  })

  it('detects consecutive currentTime stalls separately from paused videos', () => {
    const first = updatePlaybackRecoveryState(emptyState(), {
      platformVideoId: 'video-1',
      videoPaused: false,
      videoCurrentTime: 4,
    })
    const second = updatePlaybackRecoveryState(first.state, {
      platformVideoId: 'video-1',
      videoPaused: false,
      videoCurrentTime: 4,
    })

    assert.equal(second.reason, 'video_time_stalled')
    assert.deepEqual(getPlaybackRecoveryDecision(second.state, second.reason), {
      action: 'wait',
      reason: 'video_time_stalled',
    })
  })
})
