import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildRunStatusSummary,
  buildRuntimeMilestones,
  type CrawlSessionEventCount,
} from '../src/lib/runtime/run-status-summary'
import type { CrawlSession, CrawlSessionEvent, SourcingTask } from '../src/lib/types'

function makeRun(overrides: Partial<CrawlSession> = {}): CrawlSession {
  return {
    id: 'run-1',
    sourcingTaskId: 'task-1',
    sourcingTaskName: 'pregnancy',
    sessionProfileId: 'session-1',
    presetId: 'preset-1',
    sessionProfileName: 'Session',
    presetName: 'Preset',
    analysisProfileId: null,
    analysisProfileName: null,
    analysisProfileSnapshotJson: null,
    keywordText: 'pregnancy',
    approvedCountTarget: 20,
    collectedCountLimit: 100,
    collectedCount: 100,
    approvedCount: 0,
    maxDurationSeconds: 25,
    seenTotalCount: 100,
    discoveredUniqueCount: 100,
    duplicatesCount: 0,
    skippedDurationCount: 0,
    inaccessibleCount: 0,
    status: 'completed',
    sourceContext: 'keyword_player',
    progressNote: 'Collection stopped. Approved 0/20; collected 100/100.',
    lastErrorText: null,
    startedAt: '2026-04-23T09:38:15.000Z',
    finishedAt: '2026-04-23T09:50:18.000Z',
    createdAt: '2026-04-23T09:38:15.000Z',
    ...overrides,
  }
}

function makeTask(overrides: Partial<SourcingTask> = {}): SourcingTask {
  return {
    id: 'task-1',
    name: 'pregnancy',
    sessionProfileId: 'session-1',
    presetId: 'preset-1',
    sessionProfileName: 'Session',
    presetName: 'Preset',
    analysisProfileId: null,
    analysisProfileName: null,
    analysisProfileSnapshotJson: null,
    keywordText: 'pregnancy',
    approvedCountTarget: 20,
    collectedCountLimit: 100,
    collectedCount: 100,
    queuedCount: 0,
    triagedOutCount: 52,
    enrichingCount: 0,
    readyForReviewCount: 48,
    approvedCount: 0,
    rejectedCount: 0,
    retryNeededCount: 0,
    status: 'collected_limit_reached',
    progressNote: 'Collected limit reached with 100/100 candidates.',
    startedAt: '2026-04-23T09:38:15.000Z',
    finishedAt: '2026-04-23T09:50:18.000Z',
    createdAt: '2026-04-23T09:38:15.000Z',
    updatedAt: '2026-04-23T09:50:18.000Z',
    ...overrides,
  }
}

function makeEvent(eventType: string, index: number): CrawlSessionEvent {
  return {
    id: `event-${index}`,
    crawlSessionId: 'run-1',
    eventType,
    message:
      eventType === 'analysis_failed'
        ? 'AI analysis failed for queued candidate 763: fetch failed'
        : `${eventType} event ${index}`,
    eventData: null,
    eventDataJson: null,
    createdAt: `2026-04-23T09:${String(index).padStart(2, '0')}:00.000Z`,
  }
}

describe('buildRunStatusSummary', () => {
  it('keeps early Phase A milestones visible even when recent events no longer contain them', () => {
    const eventCounts: CrawlSessionEventCount[] = [
      { eventType: 'browser_attached', count: 1, latestMessage: 'Browser control established.', latestCreatedAt: '2026-04-23T09:00:00.000Z' },
      { eventType: 'entered_playback_page', count: 1, latestMessage: 'Entered playback.', latestCreatedAt: '2026-04-23T09:01:00.000Z' },
      { eventType: 'waiting_for_video_stability', count: 107, latestMessage: 'Waiting for video stability.', latestCreatedAt: '2026-04-23T09:45:00.000Z' },
      { eventType: 'queued_candidate', count: 100, latestMessage: 'Queued candidate 100.', latestCreatedAt: '2026-04-23T09:46:00.000Z' },
      { eventType: 'advanced_video', count: 100, latestMessage: 'Advanced video 100.', latestCreatedAt: '2026-04-23T09:47:00.000Z' },
      { eventType: 'analysis_failed', count: 48, latestMessage: 'AI analysis failed for queued candidate 763: fetch failed', latestCreatedAt: '2026-04-23T09:49:00.000Z' },
      { eventType: 'ownership_blocked', count: 0, latestMessage: null, latestCreatedAt: null },
    ]
    const recentEvents = Array.from({ length: 40 }, (_, index) => makeEvent(index > 34 ? 'analysis_failed' : 'advanced_video', index + 10))
    const milestones = buildRuntimeMilestones(eventCounts)
    const summary = buildRunStatusSummary({
      crawlSession: makeRun(),
      sourcingTask: makeTask(),
      recentEvents,
      eventCounts,
      milestones,
    })

    assert.equal(summary.milestoneFlags.browserAttached, true)
    assert.equal(summary.milestoneFlags.enteredPlaybackPage, true)
    assert.equal(summary.milestoneFlags.queuedCandidate, true)
    assert.equal(summary.milestoneFlags.advancedVideo, true)
    assert.equal(summary.milestones.queuedCandidate, 100)
    assert.equal(summary.milestones.advancedVideo, 100)
    assert.equal(summary.milestones.analysisFailed, 48)
    assert.equal(summary.milestones.ownershipBlocked, 0)
    assert.equal(summary.healthLevel, 'warning')
    assert.equal(
      summary.issueFlags.some((issue) => issue.code === 'analysis_failed_fetch_failed'),
      true,
    )
  })

  it('classifies ownership and attach failures as blocking issues', () => {
    const eventCounts: CrawlSessionEventCount[] = [
      { eventType: 'ownership_blocked', count: 1, latestMessage: 'Active page ownership conflict.', latestCreatedAt: '2026-04-23T09:10:00.000Z' },
      { eventType: 'attach_failed', count: 1, latestMessage: 'Could not attach to browser.', latestCreatedAt: '2026-04-23T09:11:00.000Z' },
    ]
    const summary = buildRunStatusSummary({
      crawlSession: makeRun({ status: 'paused' }),
      sourcingTask: makeTask(),
      recentEvents: [makeEvent('ownership_blocked', 10)],
      eventCounts,
    })

    assert.equal(summary.currentStage, 'paused')
    assert.equal(summary.healthLevel, 'danger')
    assert.equal(summary.milestoneFlags.ownershipBlocked, true)
    assert.equal(summary.milestoneFlags.attachFailed, true)
  })

  it('keeps completed runs completed even when they carry a danger issue', () => {
    const eventCounts: CrawlSessionEventCount[] = [
      { eventType: 'analysis_failed', count: 48, latestMessage: 'AI analysis failed for queued candidate 763: fetch failed', latestCreatedAt: '2026-04-23T09:49:00.000Z' },
    ]
    const summary = buildRunStatusSummary({
      crawlSession: makeRun({ lastErrorText: 'Downstream AI provider fetch failed after collection completed.' }),
      sourcingTask: makeTask(),
      recentEvents: [makeEvent('analysis_failed', 49)],
      eventCounts,
    })

    assert.equal(summary.currentStage, 'completed')
    assert.equal(summary.healthLevel, 'danger')
    assert.equal(summary.blockingReason, 'Downstream AI provider fetch failed after collection completed.')
  })

  it('surfaces awaiting-manual and paused states as explicit operator-visible stages', () => {
    const awaitingLogin = buildRunStatusSummary({
      crawlSession: makeRun({ status: 'awaiting_manual_login', progressNote: 'Waiting for manual login.', finishedAt: null }),
      sourcingTask: makeTask(),
      recentEvents: [],
      eventCounts: [],
    })
    const awaitingCapture = buildRunStatusSummary({
      crawlSession: makeRun({ status: 'awaiting_manual_capture', progressNote: 'Waiting for manual capture.', finishedAt: null }),
      sourcingTask: makeTask(),
      recentEvents: [],
      eventCounts: [],
    })
    const paused = buildRunStatusSummary({
      crawlSession: makeRun({ status: 'paused', progressNote: 'Run paused for operator review.', finishedAt: null }),
      sourcingTask: makeTask(),
      recentEvents: [],
      eventCounts: [],
    })
    const running = buildRunStatusSummary({
      crawlSession: makeRun({ status: 'running', progressNote: 'Run is active.', finishedAt: null }),
      sourcingTask: makeTask(),
      recentEvents: [],
      eventCounts: [],
    })

    assert.equal(awaitingLogin.currentStage, 'awaiting_manual_login')
    assert.equal(awaitingCapture.currentStage, 'awaiting_manual_capture')
    assert.equal(paused.currentStage, 'paused')
    assert.equal(running.currentStage, 'running')
  })

  it('surfaces unrecovered video playback as a distinct danger issue', () => {
    const eventCounts: CrawlSessionEventCount[] = [
      {
        eventType: 'video_playback_unrecovered',
        count: 1,
        latestMessage: 'Video playback did not recover after bounded click attempts.',
        latestCreatedAt: '2026-04-23T09:10:00.000Z',
      },
    ]
    const summary = buildRunStatusSummary({
      crawlSession: makeRun({
        status: 'paused',
        progressNote: 'Video playback did not recover.',
        lastErrorText: 'Video playback did not recover after bounded click attempts.',
        finishedAt: null,
      }),
      sourcingTask: makeTask({ status: 'active' }),
      recentEvents: [makeEvent('video_playback_unrecovered', 10)],
      eventCounts,
    })

    assert.equal(summary.currentStage, 'paused')
    assert.equal(summary.healthLevel, 'danger')
    assert.equal(
      summary.issueFlags.some((issue) => issue.code === 'video_playback_unrecovered'),
      true,
    )
    assert.equal(summary.blockingReason, 'Video playback did not recover after bounded click attempts.')
  })

  it('counts duplicate skipped events without turning the run summary into an error', () => {
    const eventCounts: CrawlSessionEventCount[] = [
      {
        eventType: 'duplicate_video_skipped',
        count: 3,
        latestMessage: 'Skipped duplicate video 123; candidate existing is already ready_for_review.',
        latestCreatedAt: '2026-04-23T09:10:00.000Z',
      },
    ]
    const summary = buildRunStatusSummary({
      crawlSession: makeRun({ status: 'running', finishedAt: null }),
      sourcingTask: makeTask({ status: 'active' }),
      recentEvents: [makeEvent('duplicate_video_skipped', 10)],
      eventCounts,
    })

    assert.equal(summary.currentStage, 'collecting')
    assert.equal(summary.healthLevel, 'info')
    assert.equal(summary.milestones.duplicateVideoSkipped, 3)
    assert.equal(summary.milestoneFlags.passedVideoStabilityGate, true)
  })
})
