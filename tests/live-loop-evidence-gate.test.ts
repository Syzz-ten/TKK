import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { applyLiveLoopEvidenceGate } from '../src/lib/crawl/live-loop-evidence-gate'
import type { PerVideoEvidenceResult } from '../src/lib/crawl/per-video-evidence'
import type { CrawlSessionEventData } from '../src/lib/types'

function makeEvidenceResult(
  overrides: Partial<PerVideoEvidenceResult> = {},
): PerVideoEvidenceResult {
  return {
    candidateWorkflowState: 'ready_for_review',
    ocrStatus: 'completed',
    analysisStatus: 'completed',
    decision: 'ready_for_review',
    decisionReason: 'Evidence package is ready for manual review.',
    evidenceCompleteness: 'complete',
    providerFailureKind: null,
    canAdvance: true,
    snapshotId: 'snapshot-1',
    savedVideoFrameCount: 3,
    savedCaptureCount: 4,
    ...overrides,
  }
}

describe('applyLiveLoopEvidenceGate', () => {
  it('pauses the run and refuses to advance when evidence is incomplete', () => {
    const pausedStatuses: Array<Record<string, unknown>> = []
    const taskStatusUpdates: Array<Record<string, unknown>> = []
    const emittedEvents: Array<{ eventType: string; eventData: CrawlSessionEventData | null }> = []

    const decision = applyLiveLoopEvidenceGate(
      {
        crawlSessionId: 'run-1',
        sourcingTaskId: 'task-1',
        platformVideoId: 'platform-video-1',
        evidenceResult: makeEvidenceResult({
          candidateWorkflowState: 'retry_needed',
          analysisStatus: 'failed',
          decision: 'retry_needed',
          decisionReason: 'AI provider is unavailable.',
          providerFailureKind: 'provider_unavailable',
          canAdvance: false,
        }),
        advanceEventData: {
          platformVideoId: 'platform-video-1',
          candidateId: 'candidate-1',
          snapshotId: 'snapshot-1',
          workflowState: 'retry_needed',
          sourcePhase: 'live_loop',
          ocrStatus: 'completed',
          analysisStatus: 'failed',
        },
      },
      {
        appendCrawlSessionEvent: (_crawlSessionId, eventType, _message, eventData) => {
          emittedEvents.push({ eventType, eventData: eventData ?? null })
        },
        updateCrawlSessionStatus: (_crawlSessionId, status, payload) => {
          pausedStatuses.push({ status, ...payload })
        },
        updateSourcingTaskStatus: (_sourcingTaskId, status, payload) => {
          taskStatusUpdates.push({ status, ...payload })
        },
      },
    )

    assert.equal(decision.shouldAdvance, false)
    assert.match(decision.gateMessage ?? '', /Evidence gate blocked/)
    assert.equal(emittedEvents.length, 0)
    assert.equal(pausedStatuses.length, 1)
    assert.equal(pausedStatuses[0]?.status, 'paused')
    assert.equal(taskStatusUpdates.length, 1)
    assert.equal(taskStatusUpdates[0]?.status, 'active')
  })

  it('emits advance_requested without pausing when evidence closure is complete', () => {
    const pausedStatuses: Array<Record<string, unknown>> = []
    const emittedEvents: Array<{ eventType: string; eventData: CrawlSessionEventData | null }> = []

    const decision = applyLiveLoopEvidenceGate(
      {
        crawlSessionId: 'run-1',
        sourcingTaskId: 'task-1',
        platformVideoId: 'platform-video-1',
        evidenceResult: makeEvidenceResult(),
        advanceEventData: {
          platformVideoId: 'platform-video-1',
          candidateId: 'candidate-1',
          snapshotId: 'snapshot-1',
          workflowState: 'ready_for_review',
          sourcePhase: 'live_loop',
          ocrStatus: 'completed',
          analysisStatus: 'completed',
        },
      },
      {
        appendCrawlSessionEvent: (_crawlSessionId, eventType, _message, eventData) => {
          emittedEvents.push({ eventType, eventData: eventData ?? null })
        },
        updateCrawlSessionStatus: (_crawlSessionId, status, payload) => {
          pausedStatuses.push({ status, ...payload })
        },
        updateSourcingTaskStatus: () => {
          throw new Error('updateSourcingTaskStatus should not be called on the success path')
        },
      },
    )

    assert.equal(decision.shouldAdvance, true)
    assert.equal(decision.gateMessage, null)
    assert.equal(pausedStatuses.length, 0)
    assert.deepEqual(
      emittedEvents.map((event) => event.eventType),
      ['advance_requested'],
    )
  })
})
