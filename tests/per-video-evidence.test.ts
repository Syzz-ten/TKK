import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  processPerVideoEvidence,
  type PerVideoEvidenceDependencies,
  type PerVideoEvidenceInput,
} from '../src/lib/crawl/per-video-evidence'
import type { AiAnalysisExecutionResult } from '../src/lib/ai/provider'
import type { CapturedFrameRecord } from '../src/lib/tiktok/frame-capture'
import type { CrawlSessionEventData } from '../src/lib/types'

interface TestHarness {
  input: PerVideoEvidenceInput
  events: Array<{ eventType: string; message: string; eventData: CrawlSessionEventData | null }>
  candidateStateUpdates: Array<{
    candidateId: string
    workflowState: string
    stateReason: string | null | undefined
    latestCrawlSessionId: string | null | undefined
    lastSnapshotId: string | null | undefined
  }>
  savedFrameCaptureBatches: Array<unknown[]>
  savedAnalyses: Array<Record<string, unknown>>
  dependencies: Partial<PerVideoEvidenceDependencies>
}

function makeFrameRecord(
  overrides: Partial<CapturedFrameRecord> = {},
): CapturedFrameRecord {
  return {
    captureScope: 'video_frame',
    frameIndex: 0,
    requestedSecond: 1,
    imagePath: '.data/test-frame.png',
    captureStatus: 'success',
    overlayText: 'pregnancy update',
    captureMethod: 'unit-test',
    captureFailureReason: null,
    ...overrides,
  }
}

function makeAiResult(
  overrides: Partial<AiAnalysisExecutionResult> = {},
): AiAnalysisExecutionResult {
  return {
    analysisStatus: 'completed',
    providerMode: 'local',
    providerLabel: 'Unit Test Local AI',
    isRealPerson: true,
    isRealisticStyle: true,
    sceneSummary: 'single person talking to camera',
    visibleActions: ['talking to camera'],
    containsProduct: false,
    containsBaby: false,
    containsTextOverlay: true,
    isAiGenerated: false,
    matchedTerms: ['pregnancy'],
    evidenceSources: ['overlay_text'],
    rawResultJson: '{"ok":true}',
    failureReason: null,
    ...overrides,
  }
}

function createHarness(
  overrides: Partial<PerVideoEvidenceInput> = {},
  dependencyOverrides: Partial<PerVideoEvidenceDependencies> = {},
): TestHarness {
  const events: Array<{ eventType: string; message: string; eventData: CrawlSessionEventData | null }> = []
  const candidateStateUpdates: Array<{
    candidateId: string
    workflowState: string
    stateReason: string | null | undefined
    latestCrawlSessionId: string | null | undefined
    lastSnapshotId: string | null | undefined
  }> = []
  const savedFrameCaptureBatches: Array<unknown[]> = []
  const savedAnalyses: Array<Record<string, unknown>> = []

  const input: PerVideoEvidenceInput = {
    page: {} as PerVideoEvidenceInput['page'],
    crawlSessionId: 'run-phase1',
    sourcePhase: 'live_loop',
    videoId: 'video-db-1',
    candidateId: 'candidate-1',
    snapshotId: 'snapshot-1',
    platformVideoId: 'platform-video-1',
    video: {
      platformVideoId: 'platform-video-1',
      url: 'https://www.tiktok.com/@demo/video/1',
      authorHandle: 'demo',
      caption: 'pregnancy update',
      durationSeconds: 18,
      publishTimestamp: '2026-04-29T09:00:00.000Z',
      accessState: 'active',
      statusReason: null,
    },
    frameTimestamps: [1, 3, 8],
    aiProviderMode: 'local',
    requireAi: true,
    keywordContext: 'pregnancy',
    analysisProfile: {
      id: 'default-analysis-profile',
      name: 'Default Real-Footage Review',
      description: 'Default profile',
      promptInstructions: 'Use direct evidence only.',
      jsonSchemaHint: '{"core":"fixed"}',
      acceptanceNotes: 'Do not infer sensitive states from appearance.',
      isDefault: true,
    },
    ...overrides,
  }

  const dependencies: Partial<PerVideoEvidenceDependencies> = {
    appendCrawlSessionEvent: (crawlSessionId, eventType, message, eventData) => {
      assert.equal(crawlSessionId, input.crawlSessionId)
      events.push({ eventType, message, eventData: eventData ?? null })
    },
    captureKeyFrames: async () => [
      makeFrameRecord({ frameIndex: 0, requestedSecond: 1 }),
      makeFrameRecord({ frameIndex: 1, requestedSecond: 3 }),
    ],
    capturePageContext: async () =>
      makeFrameRecord({
        captureScope: 'page_context',
        frameIndex: 99,
        requestedSecond: 0,
        overlayText: 'author: demo ; caption: pregnancy update',
      }),
    enrichFramesWithLocalOcr: async (frames) => ({
      mode: 'tesseract',
      appliedCount: 2,
      frames,
    }),
    runAiAnalysis: async () => makeAiResult(),
    saveAiAnalysis: (payload) => {
      savedAnalyses.push(payload as Record<string, unknown>)
    },
    saveFrameCaptures: (_videoId, _snapshotId, payload) => {
      savedFrameCaptureBatches.push(payload as unknown[])
    },
    updateTaskCandidateWorkflowState: (payload) => {
      candidateStateUpdates.push({
        candidateId: payload.candidateId,
        workflowState: payload.workflowState,
        stateReason: payload.stateReason,
        latestCrawlSessionId: payload.latestCrawlSessionId,
        lastSnapshotId: payload.lastSnapshotId,
      })
      return null
    },
    ...dependencyOverrides,
  }

  return {
    input,
    events,
    candidateStateUpdates,
    savedFrameCaptureBatches,
    savedAnalyses,
    dependencies,
  }
}

describe('processPerVideoEvidence', () => {
  it('blocks advance when AI is required but provider mode is off', async () => {
    const harness = createHarness(
      {
        aiProviderMode: 'off',
        requireAi: true,
      },
      {
        runAiAnalysis: async () => {
          throw new Error('runAiAnalysis should not be called when aiProviderMode=off')
        },
      },
    )

    const result = await processPerVideoEvidence(harness.input, harness.dependencies)

    assert.equal(result.canAdvance, false)
    assert.equal(result.candidateWorkflowState, 'retry_needed')
    assert.equal(result.providerFailureKind, 'provider_unavailable')
    assert.equal(result.analysisStatus, 'skipped')
    assert.deepEqual(
      harness.events.map((event) => event.eventType),
      [
        'evidence_capture_started',
        'captured_frames',
        'ocr_completed',
        'ai_provider_unavailable',
        'evidence_gate_blocked',
        'candidate_retry_needed',
      ],
    )
    assert.equal(
      harness.candidateStateUpdates.at(-1)?.workflowState,
      'retry_needed',
    )
  })

  it('blocks advance and marks retry_needed when AI times out', async () => {
    const harness = createHarness({}, {
      runAiAnalysis: async () =>
        makeAiResult({
          analysisStatus: 'failed',
          failureReason: 'The local AI request timed out after 30s.',
        }),
    })

    const result = await processPerVideoEvidence(harness.input, harness.dependencies)

    assert.equal(result.canAdvance, false)
    assert.equal(result.candidateWorkflowState, 'retry_needed')
    assert.equal(result.providerFailureKind, 'timeout')
    assert.ok(harness.events.some((event) => event.eventType === 'analysis_failed'))
    assert.ok(harness.events.some((event) => event.eventType === 'ai_analysis_timeout'))
    assert.ok(harness.events.some((event) => event.eventType === 'evidence_gate_blocked'))
    assert.equal(harness.candidateStateUpdates.at(-1)?.workflowState, 'retry_needed')
  })

  it('blocks advance and marks retry_needed when AI returns invalid JSON/response', async () => {
    const harness = createHarness({}, {
      runAiAnalysis: async () =>
        makeAiResult({
          analysisStatus: 'failed',
          failureReason: 'Model returned invalid response JSON.',
        }),
    })

    const result = await processPerVideoEvidence(harness.input, harness.dependencies)

    assert.equal(result.canAdvance, false)
    assert.equal(result.candidateWorkflowState, 'retry_needed')
    assert.equal(result.providerFailureKind, 'invalid_response')
    assert.ok(harness.events.some((event) => event.eventType === 'ai_response_invalid'))
    assert.ok(harness.events.some((event) => event.eventType === 'evidence_gate_blocked'))
  })

  it('blocks advance and marks retry_needed when AI provider is unavailable', async () => {
    const harness = createHarness({}, {
      runAiAnalysis: async () =>
        makeAiResult({
          analysisStatus: 'failed',
          failureReason: 'fetch failed',
        }),
    })

    const result = await processPerVideoEvidence(harness.input, harness.dependencies)

    assert.equal(result.canAdvance, false)
    assert.equal(result.candidateWorkflowState, 'retry_needed')
    assert.equal(result.providerFailureKind, 'provider_unavailable')
    assert.ok(harness.events.some((event) => event.eventType === 'ai_provider_unavailable'))
    assert.ok(harness.events.some((event) => event.eventType === 'evidence_gate_blocked'))
  })

  it('blocks advance when evidence capture fails', async () => {
    const harness = createHarness({}, {
      captureKeyFrames: async () => {
        throw new Error('page screenshot failed')
      },
    })

    const result = await processPerVideoEvidence(harness.input, harness.dependencies)

    assert.equal(result.canAdvance, false)
    assert.equal(result.candidateWorkflowState, 'retry_needed')
    assert.equal(result.analysisStatus, 'skipped')
    assert.equal(result.savedVideoFrameCount, 0)
    assert.ok(harness.events.some((event) => event.eventType === 'evidence_gate_blocked'))
    assert.deepEqual(
      harness.events.map((event) => event.eventType),
      ['evidence_capture_started', 'evidence_gate_blocked', 'candidate_retry_needed'],
    )
  })

  it('only allows advance after frames, OCR, analysis, and final candidate state are complete', async () => {
    const harness = createHarness()

    const result = await processPerVideoEvidence(harness.input, harness.dependencies)

    assert.equal(result.canAdvance, true)
    assert.equal(result.candidateWorkflowState, 'ready_for_review')
    assert.equal(result.ocrStatus, 'completed')
    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.savedVideoFrameCount, 2)
    assert.equal(result.savedCaptureCount, 3)
    assert.equal(harness.savedFrameCaptureBatches.length, 1)
    assert.equal(harness.savedFrameCaptureBatches[0]?.length, 3)
    assert.equal(harness.savedAnalyses.length, 1)
    assert.equal(harness.savedAnalyses[0]?.analysisProfileId, 'default-analysis-profile')
    assert.equal(harness.savedAnalyses[0]?.analysisProfileName, 'Default Real-Footage Review')
    assert.match(String(harness.savedAnalyses[0]?.analysisProfileSnapshotJson ?? ''), /Use direct evidence only\./)
    assert.deepEqual(
      harness.events.map((event) => event.eventType),
      [
        'evidence_capture_started',
        'captured_frames',
        'ocr_completed',
        'analysis_started',
        'analysis_completed',
        'candidate_ready_for_review',
      ],
    )
    assert.deepEqual(
      harness.candidateStateUpdates.map((update) => update.workflowState),
      ['enriching', 'ready_for_review'],
    )
  })

  it('passes the run-selected analysis profile into runAiAnalysis', async () => {
    let receivedProfileId: string | null = null
    let receivedProfileName: string | null = null
    const harness = createHarness({}, {
      runAiAnalysis: async (payload) => {
        receivedProfileId = payload.analysisProfile?.id ?? null
        receivedProfileName = payload.analysisProfile?.name ?? null
        return makeAiResult()
      },
    })

    await processPerVideoEvidence(harness.input, harness.dependencies)

    assert.equal(receivedProfileId, 'default-analysis-profile')
    assert.equal(receivedProfileName, 'Default Real-Footage Review')
  })
})
