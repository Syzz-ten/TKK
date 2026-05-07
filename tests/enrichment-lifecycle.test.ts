import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildBacklogRecoveryExecutionPlan,
  buildBacklogRecoveryResultPlan,
  buildEnrichmentSessionLostSummary,
  getEnrichmentSessionAvailability,
  isEnrichmentSessionLostError,
} from '../src/lib/crawl/enrichment-lifecycle'

test('getEnrichmentSessionAvailability rejects a closed page before enrichment starts', () => {
  const result = getEnrichmentSessionAvailability({
    pageClosed: true,
    browserConnected: true,
  })

  assert.equal(result.ok, false)
  assert.equal(result.code, 'page_closed')
  assert.match(result.message ?? '', /already closed/i)
})

test('getEnrichmentSessionAvailability rejects a disconnected browser context', () => {
  const result = getEnrichmentSessionAvailability({
    pageClosed: false,
    browserConnected: false,
  })

  assert.equal(result.ok, false)
  assert.equal(result.code, 'browser_disconnected')
  assert.match(result.message ?? '', /disconnected/i)
})

test('isEnrichmentSessionLostError detects the closed-context Playwright failure', () => {
  assert.equal(
    isEnrichmentSessionLostError(
      new Error('browserContext.newPage: Target page, context or browser has been closed'),
    ),
    true,
  )
  assert.equal(isEnrichmentSessionLostError(new Error('The candidate page did not expose a recordable TikTok video.')), false)
})

test('buildEnrichmentSessionLostSummary keeps untouched backlog queued before any candidate starts', () => {
  const summary = buildEnrichmentSessionLostSummary({
    stage: 'before_start',
    code: 'browser_disconnected',
    processedCount: 0,
    remainingQueuedCount: 12,
    failureDetail: 'The browser context disconnected before queued candidates could finish enrichment.',
  })

  assert.equal(summary.candidateStateReason, null)
  assert.match(summary.runProgressNote, /12 queued candidates were left untouched/i)
})

test('buildEnrichmentSessionLostSummary marks only the in-flight candidate for retry when session is lost mid-enrichment', () => {
  const summary = buildEnrichmentSessionLostSummary({
    stage: 'during_candidate',
    code: 'context_closed_error',
    platformVideoId: '7629531428069362957',
    processedCount: 4,
    remainingQueuedCount: 7,
    failureDetail: 'browserContext.newPage: Target page, context or browser has been closed',
  })

  assert.match(summary.runProgressNote, /Remaining queued candidates were left untouched: 7/i)
  assert.match(summary.candidateStateReason ?? '', /Reopen the saved session and retry enrichment/i)
  assert.match(summary.candidateStateReason ?? '', /7629531428069362957/)
})

test('backlog recovery plan prioritizes queued backlog before any new collection', () => {
  const plan = buildBacklogRecoveryExecutionPlan({
    queuedBacklogCount: 19,
    availability: {
      ok: true,
      code: null,
      message: null,
    },
  })

  assert.equal(plan.processBacklogFirst, true)
  assert.equal(plan.allowCollectionBeforeBacklog, false)
  assert.equal(plan.attemptContextRecoveryBeforeBacklog, false)
})

test('backlog recovery plan attempts context recovery when the collection page is already closed', () => {
  const plan = buildBacklogRecoveryExecutionPlan({
    queuedBacklogCount: 19,
    availability: {
      ok: false,
      code: 'page_closed',
      message: 'The browser page used for collection is already closed, so enrichment cannot continue.',
    },
  })

  assert.equal(plan.processBacklogFirst, true)
  assert.equal(plan.allowCollectionBeforeBacklog, false)
  assert.equal(plan.attemptContextRecoveryBeforeBacklog, true)
})

test('successful backlog recovery clears queued work without producing new collection events', () => {
  const plan = buildBacklogRecoveryResultPlan({
    queuedBacklogCount: 19,
    processedCount: 19,
    remainingQueuedCount: 0,
    stage: 'during_candidate',
    recovered: true,
  })

  assert.equal(plan.emitEnrichmentSessionLost, false)
  assert.equal(plan.emitEnrichmentFailed, false)
  assert.equal(plan.untouchedBacklogState, 'none')
  assert.equal(plan.inFlightCandidateState, null)
  assert.equal(plan.emitQueuedCandidate, false)
  assert.equal(plan.emitAdvancedVideo, false)
  assert.equal(plan.clearedQueuedCount, 19)
})

test('failed backlog recovery before start keeps untouched backlog queued and emits one session-lost signal', () => {
  const plan = buildBacklogRecoveryResultPlan({
    queuedBacklogCount: 19,
    processedCount: 0,
    remainingQueuedCount: 19,
    stage: 'before_start',
    recovered: false,
  })

  assert.equal(plan.emitEnrichmentSessionLost, true)
  assert.equal(plan.emitEnrichmentFailed, false)
  assert.equal(plan.untouchedBacklogState, 'queued')
  assert.equal(plan.inFlightCandidateState, null)
  assert.equal(plan.emitQueuedCandidate, false)
  assert.equal(plan.emitAdvancedVideo, false)
})

test('failed backlog recovery during candidate marks only the in-flight candidate for retry', () => {
  const plan = buildBacklogRecoveryResultPlan({
    queuedBacklogCount: 19,
    processedCount: 4,
    remainingQueuedCount: 15,
    stage: 'during_candidate',
    recovered: false,
  })

  assert.equal(plan.emitEnrichmentSessionLost, true)
  assert.equal(plan.emitEnrichmentFailed, false)
  assert.equal(plan.untouchedBacklogState, 'queued')
  assert.equal(plan.inFlightCandidateState, 'retry_needed')
  assert.equal(plan.emitQueuedCandidate, false)
  assert.equal(plan.emitAdvancedVideo, false)
  assert.equal(plan.clearedQueuedCount, 4)
})

test('backlog recovery failure keeps untouched backlog queued and never falls back to new collection events', () => {
  const executionPlan = buildBacklogRecoveryExecutionPlan({
    queuedBacklogCount: 19,
    availability: {
      ok: false,
      code: 'browser_disconnected',
      message: 'The browser context disconnected before queued candidates could finish enrichment.',
    },
  })
  const resultPlan = buildBacklogRecoveryResultPlan({
    queuedBacklogCount: 19,
    processedCount: 0,
    remainingQueuedCount: 19,
    stage: 'before_start',
    recovered: false,
  })

  assert.equal(executionPlan.processBacklogFirst, true)
  assert.equal(executionPlan.allowCollectionBeforeBacklog, false)
  assert.equal(resultPlan.untouchedBacklogState, 'queued')
  assert.equal(resultPlan.emitEnrichmentSessionLost, true)
  assert.equal(resultPlan.emitEnrichmentFailed, false)
  assert.equal(resultPlan.emitQueuedCandidate, false)
  assert.equal(resultPlan.emitAdvancedVideo, false)
})
