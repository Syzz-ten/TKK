import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  computeGrowthMetrics,
  formatPositiveDelta,
  normalizeFrameTimestamps,
  shouldSkipHeavyProcessing,
} from '@/lib/domain/video-metrics'
import type { VideoSnapshot } from '@/lib/types'

describe('normalizeFrameTimestamps', () => {
  it('deduplicates, filters invalid values, and sorts ascending', () => {
    assert.deepEqual(normalizeFrameTimestamps('8, 3, 3, x, -1, 1'), [1, 3, 8])
  })
})

describe('shouldSkipHeavyProcessing', () => {
  it('skips only when duration exceeds the configured limit', () => {
    assert.equal(shouldSkipHeavyProcessing(26, 25), true)
    assert.equal(shouldSkipHeavyProcessing(25, 25), false)
    assert.equal(shouldSkipHeavyProcessing(null, 25), false)
  })
})

describe('computeGrowthMetrics', () => {
  const previousSnapshot: VideoSnapshot = {
    id: 'snapshot-1',
    videoId: 'video-1',
    crawlSessionId: null,
    snapshotTimestamp: '2026-04-01T08:00:00.000Z',
    viewCount: 1200,
    likeCount: 100,
    commentCount: 9,
    favoriteCount: 5,
    shareCount: 2,
    accessState: 'active',
    statusReason: null,
    url: null,
  }

  const latestSnapshot: VideoSnapshot = {
    id: 'snapshot-2',
    videoId: 'video-1',
    crawlSessionId: null,
    snapshotTimestamp: '2026-04-02T08:00:00.000Z',
    viewCount: 2400,
    likeCount: 180,
    commentCount: 21,
    favoriteCount: 8,
    shareCount: 4,
    accessState: 'active',
    statusReason: null,
    url: null,
  }

  it('computes absolute and ratio growth when both snapshots exist', () => {
    assert.deepEqual(computeGrowthMetrics(previousSnapshot, latestSnapshot), {
      viewDelta: 1200,
      viewRatio: 2,
      likeDelta: 80,
      commentDelta: 12,
      favoriteDelta: 3,
    })
  })

  it('returns null growth values when there is no latest snapshot', () => {
    assert.deepEqual(computeGrowthMetrics(previousSnapshot, null), {
      viewDelta: null,
      viewRatio: null,
      likeDelta: null,
      commentDelta: null,
      favoriteDelta: null,
    })
  })

  it('returns null growth values when there is no previous snapshot', () => {
    assert.deepEqual(computeGrowthMetrics(null, latestSnapshot), {
      viewDelta: null,
      viewRatio: null,
      likeDelta: null,
      commentDelta: null,
      favoriteDelta: null,
    })
  })
})

describe('formatPositiveDelta', () => {
  it('formats only positive deltas with a plus sign', () => {
    assert.equal(formatPositiveDelta(12), '+12')
    assert.equal(formatPositiveDelta(1200), '+1,200')
    assert.equal(formatPositiveDelta(0), null)
    assert.equal(formatPositiveDelta(-3), null)
    assert.equal(formatPositiveDelta(null), null)
  })
})
