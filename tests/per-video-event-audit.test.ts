import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { auditPerVideoEventSequence } from '../src/lib/crawl/per-video-event-audit'
import type { CrawlSessionEvent, CrawlSessionEventData } from '../src/lib/types'

const baseEventData = {
  platformVideoId: 'video-1',
  candidateId: 'candidate-1',
  snapshotId: 'snapshot-1',
  workflowState: 'queued',
  sourcePhase: 'live_loop',
  ocrStatus: 'pending',
  analysisStatus: 'pending',
}

function makeEvent(eventType: string, index: number, eventData: CrawlSessionEventData | null = baseEventData): CrawlSessionEvent {
  return {
    id: `event-${index}`,
    crawlSessionId: 'run-1',
    eventType,
    message: `${eventType} ${index}`,
    eventData,
    eventDataJson: eventData ? JSON.stringify(eventData) : null,
    createdAt: `2026-04-24T09:${String(index).padStart(2, '0')}:00.000Z`,
  }
}

describe('auditPerVideoEventSequence', () => {
  it('accepts a same-candidate evidence chain where advance happens after evidence closure', () => {
    const events = [
      makeEvent('video_stability_passed', 1),
      makeEvent('candidate_recorded', 2),
      makeEvent('evidence_capture_started', 3),
      makeEvent('captured_frames', 4),
      makeEvent('ocr_completed', 5, { ...baseEventData, ocrStatus: 'completed' }),
      makeEvent('analysis_started', 6, { ...baseEventData, analysisStatus: 'started' }),
      makeEvent('analysis_completed', 7, { ...baseEventData, analysisStatus: 'completed' }),
      makeEvent('candidate_ready_for_review', 8, { ...baseEventData, workflowState: 'ready_for_review', analysisStatus: 'completed' }),
      makeEvent('advance_requested', 9, { ...baseEventData, workflowState: 'ready_for_review', analysisStatus: 'completed' }),
      makeEvent('advanced_video', 10, { ...baseEventData, workflowState: 'ready_for_review', analysisStatus: 'completed' }),
    ]

    const [record] = auditPerVideoEventSequence(events)

    assert.ok(record)
    assert.equal(record.auditable, true)
    assert.equal(record.platformVideoId, 'video-1')
    assert.equal(record.candidateId, 'candidate-1')
    assert.equal(record.snapshotId, 'snapshot-1')
    assert.equal(record.hasCapturedFramesBeforeAdvance, true)
    assert.equal(record.hasOcrResultBeforeAdvance, true)
    assert.equal(record.hasAnalysisResultBeforeAdvance, true)
    assert.equal(record.hasCandidateFinalStateBeforeAdvance, true)
    assert.equal(record.hasAdvanceAfterEvidenceClosure, true)
    assert.equal(record.terminalAdvanceOutcome, 'advanced')
    assert.equal(record.supersededByLaterAdvance, false)
    assert.equal(record.countsTowardAcceptance, true)
  })

  it('rejects a chain where advanced_video happens before analysis and final candidate state', () => {
    const events = [
      makeEvent('video_stability_passed', 1),
      makeEvent('candidate_recorded', 2),
      makeEvent('evidence_capture_started', 3),
      makeEvent('captured_frames', 4),
      makeEvent('ocr_completed', 5, { ...baseEventData, ocrStatus: 'completed' }),
      makeEvent('advance_requested', 6),
      makeEvent('advanced_video', 7),
      makeEvent('analysis_completed', 8, { ...baseEventData, analysisStatus: 'completed' }),
      makeEvent('candidate_ready_for_review', 9, { ...baseEventData, workflowState: 'ready_for_review' }),
    ]

    const [record] = auditPerVideoEventSequence(events)

    assert.ok(record)
    assert.equal(record.hasCapturedFramesBeforeAdvance, true)
    assert.equal(record.hasOcrResultBeforeAdvance, true)
    assert.equal(record.hasAnalysisResultBeforeAdvance, false)
    assert.equal(record.hasCandidateFinalStateBeforeAdvance, false)
    assert.equal(record.hasAdvanceAfterEvidenceClosure, false)
    assert.equal(record.terminalAdvanceOutcome, 'advanced')
    assert.equal(record.countsTowardAcceptance, true)
  })

  it('ignores old or incomplete events without auditable eventData', () => {
    const records = auditPerVideoEventSequence([
      makeEvent('captured_frames', 1, null),
      makeEvent('analysis_completed', 2, { candidateId: 'candidate-1' }),
      makeEvent('advanced_video', 3, null),
    ])

    assert.deepEqual(records, [])
  })

  it('keeps a retried snapshot record but does not count it as a failure when a later snapshot advances', () => {
    const retrySnapshotData = {
      ...baseEventData,
      snapshotId: 'snapshot-retry-1',
      workflowState: 'ready_for_review',
      ocrStatus: 'completed',
      analysisStatus: 'completed',
    }
    const laterSnapshotData = {
      ...baseEventData,
      snapshotId: 'snapshot-retry-2',
      workflowState: 'ready_for_review',
      ocrStatus: 'completed',
      analysisStatus: 'completed',
    }

    const records = auditPerVideoEventSequence([
      makeEvent('video_stability_passed', 1, retrySnapshotData),
      makeEvent('candidate_recorded', 2, retrySnapshotData),
      makeEvent('evidence_capture_started', 3, retrySnapshotData),
      makeEvent('captured_frames', 4, retrySnapshotData),
      makeEvent('ocr_completed', 5, retrySnapshotData),
      makeEvent('analysis_started', 6, retrySnapshotData),
      makeEvent('analysis_completed', 7, retrySnapshotData),
      makeEvent('candidate_ready_for_review', 8, retrySnapshotData),
      makeEvent('advance_requested', 9, retrySnapshotData),
      makeEvent('advance_failed', 10, retrySnapshotData),
      makeEvent('video_stability_passed', 11, laterSnapshotData),
      makeEvent('candidate_recorded', 12, laterSnapshotData),
      makeEvent('evidence_capture_started', 13, laterSnapshotData),
      makeEvent('captured_frames', 14, laterSnapshotData),
      makeEvent('ocr_completed', 15, laterSnapshotData),
      makeEvent('analysis_started', 16, laterSnapshotData),
      makeEvent('analysis_completed', 17, laterSnapshotData),
      makeEvent('candidate_ready_for_review', 18, laterSnapshotData),
      makeEvent('advance_requested', 19, laterSnapshotData),
      makeEvent('advanced_video', 20, laterSnapshotData),
    ])

    assert.equal(records.length, 2)

    const [supersededRecord, successfulRecord] = records
    assert.ok(supersededRecord)
    assert.equal(supersededRecord.snapshotId, 'snapshot-retry-1')
    assert.equal(supersededRecord.terminalAdvanceOutcome, 'advance_failed')
    assert.equal(supersededRecord.supersededByLaterAdvance, true)
    assert.equal(supersededRecord.countsTowardAcceptance, false)
    assert.equal(supersededRecord.hasAdvanceAfterEvidenceClosure, false)
    assert.ok(supersededRecord.eventTypes.includes('advance_failed'))

    assert.ok(successfulRecord)
    assert.equal(successfulRecord.snapshotId, 'snapshot-retry-2')
    assert.equal(successfulRecord.terminalAdvanceOutcome, 'advanced')
    assert.equal(successfulRecord.supersededByLaterAdvance, false)
    assert.equal(successfulRecord.countsTowardAcceptance, true)
    assert.equal(successfulRecord.hasAdvanceAfterEvidenceClosure, true)
  })
})
