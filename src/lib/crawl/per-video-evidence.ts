import type { Page } from 'playwright-core'

import { runAiAnalysis, type AiAnalysisExecutionResult } from '@/lib/ai/provider'
import { enrichFramesWithLocalOcr } from '@/lib/ocr/local-ocr'
import {
  appendCrawlSessionEvent,
  saveAiAnalysis,
  saveFrameCaptures,
  updateTaskCandidateWorkflowState,
} from '@/lib/repository'
import { captureKeyFrames, capturePageContext, type CapturedFrameRecord } from '@/lib/tiktok/frame-capture'
import type {
  AiProviderMode,
  AnalysisProfileSnapshot,
  CandidateWorkflowState,
  CrawlSessionEventData,
  VideoAccessState,
} from '@/lib/types'

export type PerVideoEvidenceSourcePhase = 'live_loop' | 'resume_backlog' | 'post_collection'
export type PerVideoOcrStatus = 'pending' | 'completed' | 'failed' | 'skipped'
export type PerVideoAnalysisStatus = 'pending' | 'completed' | 'failed' | 'skipped'
export type PerVideoDecision = 'ready_for_review' | 'triaged_out' | 'retry_needed'
export type PerVideoProviderFailureKind =
  | 'provider_unavailable'
  | 'timeout'
  | 'invalid_response'
  | 'analysis_failed'
  | null

export interface PerVideoEvidenceInput {
  page: Page
  crawlSessionId: string
  sourcePhase: PerVideoEvidenceSourcePhase
  videoId: string
  candidateId: string
  snapshotId: string
  platformVideoId: string
  video: {
    platformVideoId: string
    url: string
    authorHandle: string | null
    caption: string | null
    durationSeconds: number | null
    publishTimestamp: string | null
    accessState?: VideoAccessState | null
    statusReason?: string | null
  }
  frameTimestamps: number[]
  aiProviderMode: AiProviderMode
  requireAi: boolean
  keywordContext?: string | null
  analysisProfile?: AnalysisProfileSnapshot | null
}

export interface PerVideoEvidenceResult {
  candidateWorkflowState: CandidateWorkflowState
  ocrStatus: PerVideoOcrStatus
  analysisStatus: PerVideoAnalysisStatus
  decision: PerVideoDecision
  decisionReason: string
  evidenceCompleteness: 'complete' | 'partial' | 'missing'
  providerFailureKind: PerVideoProviderFailureKind
  canAdvance: boolean
  snapshotId: string
  savedVideoFrameCount: number
  savedCaptureCount: number
}

export interface PerVideoEvidenceDependencies {
  appendCrawlSessionEvent: typeof appendCrawlSessionEvent
  captureKeyFrames: typeof captureKeyFrames
  capturePageContext: typeof capturePageContext
  enrichFramesWithLocalOcr: typeof enrichFramesWithLocalOcr
  runAiAnalysis: typeof runAiAnalysis
  saveAiAnalysis: typeof saveAiAnalysis
  saveFrameCaptures: typeof saveFrameCaptures
  updateTaskCandidateWorkflowState: typeof updateTaskCandidateWorkflowState
}

const defaultPerVideoEvidenceDependencies: PerVideoEvidenceDependencies = {
  appendCrawlSessionEvent,
  captureKeyFrames,
  capturePageContext,
  enrichFramesWithLocalOcr,
  runAiAnalysis,
  saveAiAnalysis,
  saveFrameCaptures,
  updateTaskCandidateWorkflowState,
}

export function buildPerVideoEventData(
  input: Pick<
    PerVideoEvidenceInput,
    'platformVideoId' | 'candidateId' | 'snapshotId' | 'sourcePhase'
  >,
  overrides: Partial<{
    workflowState: CandidateWorkflowState | null
    ocrStatus: PerVideoOcrStatus | null
    analysisStatus: PerVideoAnalysisStatus | null
    decision: PerVideoDecision | null
    decisionReason: string | null
    evidenceCompleteness: PerVideoEvidenceResult['evidenceCompleteness'] | null
    providerFailureKind: PerVideoProviderFailureKind
    savedVideoFrameCount: number | null
    savedCaptureCount: number | null
  }> = {},
): CrawlSessionEventData {
  return {
    platformVideoId: input.platformVideoId,
    candidateId: input.candidateId,
    snapshotId: input.snapshotId,
    workflowState: overrides.workflowState ?? null,
    sourcePhase: input.sourcePhase,
    ocrStatus: overrides.ocrStatus ?? null,
    analysisStatus: overrides.analysisStatus ?? null,
    decision: overrides.decision ?? null,
    decisionReason: overrides.decisionReason ?? null,
    evidenceCompleteness: overrides.evidenceCompleteness ?? null,
    providerFailureKind: overrides.providerFailureKind ?? null,
    savedVideoFrameCount: overrides.savedVideoFrameCount ?? null,
    savedCaptureCount: overrides.savedCaptureCount ?? null,
  }
}

function buildFrameCaptureDiagnostics(frames: CapturedFrameRecord[]) {
  return frames
    .filter((frame) => frame.captureScope === 'video_frame')
    .map((frame) => {
      const frameLabel = `F${frame.frameIndex + 1}@${frame.requestedSecond}s`
      if (frame.imagePath) {
        return `${frameLabel}:saved via ${frame.captureMethod ?? 'unknown-method'}`
      }

      return `${frameLabel}:missing (${frame.captureFailureReason ?? 'unknown-capture-failure'})`
    })
    .join(' ; ')
}

export function classifyAiProviderFailure(message: string | null | undefined): PerVideoProviderFailureKind {
  const normalized = (message ?? '').toLowerCase()
  if (!normalized) {
    return 'analysis_failed'
  }

  if (
    normalized.includes('fetch failed') ||
    normalized.includes('no endpoint') ||
    normalized.includes('no model') ||
    normalized.includes('econn') ||
    normalized.includes('enotfound')
  ) {
    return 'provider_unavailable'
  }

  if (normalized.includes('timeout') || normalized.includes('timed out')) {
    return 'timeout'
  }

  if (
    normalized.includes('json') ||
    normalized.includes('parse') ||
    normalized.includes('parsable') ||
    normalized.includes('invalid response')
  ) {
    return 'invalid_response'
  }

  return 'analysis_failed'
}

function providerFailureEventType(kind: PerVideoProviderFailureKind) {
  if (kind === 'provider_unavailable') {
    return 'ai_provider_unavailable'
  }
  if (kind === 'timeout') {
    return 'ai_analysis_timeout'
  }
  if (kind === 'invalid_response') {
    return 'ai_response_invalid'
  }
  return 'analysis_failed'
}

function extendRawResultJson(
  rawResultJson: string | null,
  derived: Pick<
    PerVideoEvidenceResult,
    'decision' | 'decisionReason' | 'evidenceCompleteness' | 'providerFailureKind' | 'canAdvance'
  >,
) {
  let parsed: unknown = null
  if (rawResultJson) {
    try {
      parsed = JSON.parse(rawResultJson)
    } catch {
      parsed = rawResultJson
    }
  }

  return JSON.stringify({
    modelResult: parsed,
    tkccltoDerived: derived,
  })
}

function saveAnalysis(
  deps: PerVideoEvidenceDependencies,
  input: {
  videoId: string
  snapshotId: string
  analysisProfile: AnalysisProfileSnapshot | null | undefined
  aiResult: AiAnalysisExecutionResult
  derived: Pick<
    PerVideoEvidenceResult,
    'decision' | 'decisionReason' | 'evidenceCompleteness' | 'providerFailureKind' | 'canAdvance'
  >
},
) {
  deps.saveAiAnalysis({
    videoId: input.videoId,
    snapshotId: input.snapshotId,
    providerMode: input.aiResult.providerMode,
    providerLabel: input.aiResult.providerLabel,
    analysisStatus: input.aiResult.analysisStatus,
    analysisProfileId: input.analysisProfile?.id ?? null,
    analysisProfileName: input.analysisProfile?.name ?? null,
    analysisProfileSnapshotJson: input.analysisProfile ? JSON.stringify(input.analysisProfile) : null,
    isRealPerson: input.aiResult.isRealPerson,
    isRealisticStyle: input.aiResult.isRealisticStyle,
    sceneSummary: input.aiResult.sceneSummary,
    visibleActions: input.aiResult.visibleActions,
    containsProduct: input.aiResult.containsProduct,
    containsBaby: input.aiResult.containsBaby,
    containsTextOverlay: input.aiResult.containsTextOverlay,
    isAiGenerated: input.aiResult.isAiGenerated,
    matchedTerms: input.aiResult.matchedTerms,
    evidenceSources: input.aiResult.evidenceSources,
    rawResultJson: extendRawResultJson(input.aiResult.rawResultJson, input.derived),
    failureReason: input.aiResult.failureReason,
  })
}

function markCandidate(
  deps: PerVideoEvidenceDependencies,
  input: {
  crawlSessionId: string
  candidateId: string
  snapshotId: string
  workflowState: CandidateWorkflowState
  reason: string
},
) {
  deps.updateTaskCandidateWorkflowState({
    candidateId: input.candidateId,
    workflowState: input.workflowState,
    stateReason: input.reason,
    latestCrawlSessionId: input.crawlSessionId,
    lastSnapshotId: input.snapshotId,
  })
}

function candidateEventType(workflowState: CandidateWorkflowState) {
  if (workflowState === 'ready_for_review') {
    return 'candidate_ready_for_review'
  }
  if (workflowState === 'triaged_out') {
    return 'candidate_triaged_out'
  }
  return 'candidate_retry_needed'
}

function emitCandidateState(
  deps: PerVideoEvidenceDependencies,
  input: {
  crawlSessionId: string
  evidenceInput: PerVideoEvidenceInput
  workflowState: CandidateWorkflowState
  ocrStatus: PerVideoOcrStatus
  analysisStatus: PerVideoAnalysisStatus
  decision: PerVideoDecision
  decisionReason: string
  evidenceCompleteness: PerVideoEvidenceResult['evidenceCompleteness']
  providerFailureKind: PerVideoProviderFailureKind
},
) {
  const eventType = candidateEventType(input.workflowState)
  deps.appendCrawlSessionEvent(
    input.crawlSessionId,
    eventType,
    `Candidate ${input.evidenceInput.platformVideoId} moved to ${input.workflowState}: ${input.decisionReason}`,
    buildPerVideoEventData(input.evidenceInput, {
      workflowState: input.workflowState,
      ocrStatus: input.ocrStatus,
      analysisStatus: input.analysisStatus,
      decision: input.decision,
      decisionReason: input.decisionReason,
      evidenceCompleteness: input.evidenceCompleteness,
      providerFailureKind: input.providerFailureKind,
    }),
  )
}

function buildRetryResult(input: {
  evidenceInput: PerVideoEvidenceInput
  ocrStatus: PerVideoOcrStatus
  analysisStatus: PerVideoAnalysisStatus
  reason: string
  providerFailureKind?: PerVideoProviderFailureKind
  savedVideoFrameCount?: number
  savedCaptureCount?: number
}): PerVideoEvidenceResult {
  return {
    candidateWorkflowState: 'retry_needed',
    ocrStatus: input.ocrStatus,
    analysisStatus: input.analysisStatus,
    decision: 'retry_needed',
    decisionReason: input.reason,
    evidenceCompleteness: input.savedVideoFrameCount ? 'partial' : 'missing',
    providerFailureKind: input.providerFailureKind ?? null,
    canAdvance: false,
    snapshotId: input.evidenceInput.snapshotId,
    savedVideoFrameCount: input.savedVideoFrameCount ?? 0,
    savedCaptureCount: input.savedCaptureCount ?? 0,
  }
}

export async function processPerVideoEvidence(
  input: PerVideoEvidenceInput,
  dependencyOverrides: Partial<PerVideoEvidenceDependencies> = {},
): Promise<PerVideoEvidenceResult> {
  const deps: PerVideoEvidenceDependencies = {
    ...defaultPerVideoEvidenceDependencies,
    ...dependencyOverrides,
  }

  deps.appendCrawlSessionEvent(
    input.crawlSessionId,
    'evidence_capture_started',
    `Starting evidence capture for ${input.platformVideoId}.`,
    buildPerVideoEventData(input, {
      workflowState: 'enriching',
      ocrStatus: 'pending',
      analysisStatus: 'pending',
    }),
  )

  markCandidate(deps, {
    crawlSessionId: input.crawlSessionId,
    candidateId: input.candidateId,
    snapshotId: input.snapshotId,
    workflowState: 'enriching',
    reason: 'Evidence-gated per-video processing started.',
  })

  let capturedFrames: CapturedFrameRecord[] = []
  let pageContextCapture: CapturedFrameRecord | null = null
  try {
    capturedFrames = await deps.captureKeyFrames({
      page: input.page,
      videoId: input.videoId,
      snapshotId: input.snapshotId,
      frameTimestamps: input.frameTimestamps,
    })
    pageContextCapture = await deps.capturePageContext({
      page: input.page,
      videoId: input.videoId,
      snapshotId: input.snapshotId,
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown evidence capture failure.'
    markCandidate(deps, {
      crawlSessionId: input.crawlSessionId,
      candidateId: input.candidateId,
      snapshotId: input.snapshotId,
      workflowState: 'retry_needed',
      reason,
    })
    const retryResult = buildRetryResult({
      evidenceInput: input,
      ocrStatus: 'skipped',
      analysisStatus: 'skipped',
      reason,
    })
    deps.appendCrawlSessionEvent(
      input.crawlSessionId,
      'evidence_gate_blocked',
      `Evidence gate blocked ${input.platformVideoId}: ${reason}`,
      buildPerVideoEventData(input, retryResult),
    )
    emitCandidateState(deps, {
      crawlSessionId: input.crawlSessionId,
      evidenceInput: input,
      workflowState: 'retry_needed',
      ocrStatus: retryResult.ocrStatus,
      analysisStatus: retryResult.analysisStatus,
      decision: retryResult.decision,
      decisionReason: retryResult.decisionReason,
      evidenceCompleteness: retryResult.evidenceCompleteness,
      providerFailureKind: retryResult.providerFailureKind,
    })
    return retryResult
  }

  const captureRecords = pageContextCapture ? [...capturedFrames, pageContextCapture] : capturedFrames
  let ocrStatus: PerVideoOcrStatus = 'skipped'
  let ocrFrames = captureRecords
  try {
    const ocrResult = await deps.enrichFramesWithLocalOcr(captureRecords)
    ocrFrames = ocrResult.frames
    ocrStatus = ocrResult.mode === 'tesseract' && ocrResult.appliedCount > 0 ? 'completed' : 'skipped'
  } catch {
    ocrStatus = 'failed'
  }

  deps.saveFrameCaptures(
    input.videoId,
    input.snapshotId,
    ocrFrames.map((frame) => ({
      videoId: input.videoId,
      snapshotId: input.snapshotId,
      captureScope: frame.captureScope,
      frameIndex: frame.frameIndex,
      requestedSecond: frame.requestedSecond,
      imagePath: frame.imagePath,
      captureStatus: frame.captureStatus,
      overlayText: frame.overlayText,
      captureMethod: frame.captureMethod,
      captureFailureReason: frame.captureFailureReason,
    })),
  )

  const savedVideoFrameCount = ocrFrames.filter((frame) => frame.captureScope === 'video_frame' && frame.imagePath).length
  const savedCaptureCount = ocrFrames.filter((frame) => frame.imagePath).length
  const frameDiagnostics = buildFrameCaptureDiagnostics(ocrFrames)
  deps.appendCrawlSessionEvent(
    input.crawlSessionId,
    'captured_frames',
    `Saved ${savedVideoFrameCount}/${capturedFrames.length} key frame images for ${input.platformVideoId}. OCR status: ${ocrStatus}. Frame diagnostics: ${frameDiagnostics || 'none'}.`,
    buildPerVideoEventData(input, {
      workflowState: 'enriching',
      ocrStatus,
      analysisStatus: 'pending',
      savedVideoFrameCount,
      savedCaptureCount,
    }),
  )
  deps.appendCrawlSessionEvent(
    input.crawlSessionId,
    ocrStatus === 'completed' ? 'ocr_completed' : ocrStatus === 'failed' ? 'ocr_failed' : 'ocr_skipped',
    `OCR ${ocrStatus} for ${input.platformVideoId}.`,
    buildPerVideoEventData(input, {
      workflowState: 'enriching',
      ocrStatus,
      analysisStatus: 'pending',
      savedVideoFrameCount,
      savedCaptureCount,
    }),
  )

  if (savedVideoFrameCount === 0) {
    const reason = 'No usable video evidence frames were saved.'
    markCandidate(deps, {
      crawlSessionId: input.crawlSessionId,
      candidateId: input.candidateId,
      snapshotId: input.snapshotId,
      workflowState: 'retry_needed',
      reason,
    })
    const retryResult = buildRetryResult({
      evidenceInput: input,
      ocrStatus,
      analysisStatus: 'skipped',
      reason,
      savedVideoFrameCount,
      savedCaptureCount,
    })
    deps.appendCrawlSessionEvent(
      input.crawlSessionId,
      'evidence_gate_blocked',
      `Evidence gate blocked ${input.platformVideoId}: ${reason}`,
      buildPerVideoEventData(input, retryResult),
    )
    emitCandidateState(deps, {
      crawlSessionId: input.crawlSessionId,
      evidenceInput: input,
      workflowState: 'retry_needed',
      ocrStatus: retryResult.ocrStatus,
      analysisStatus: retryResult.analysisStatus,
      decision: retryResult.decision,
      decisionReason: retryResult.decisionReason,
      evidenceCompleteness: retryResult.evidenceCompleteness,
      providerFailureKind: retryResult.providerFailureKind,
    })
    return retryResult
  }

  if (input.aiProviderMode === 'off') {
    if (input.requireAi) {
      const reason = 'AI provider is disabled, but evidence-gated mode requires AI analysis.'
      const retryResult = buildRetryResult({
        evidenceInput: input,
        ocrStatus,
        analysisStatus: 'skipped',
        reason,
        providerFailureKind: 'provider_unavailable',
        savedVideoFrameCount,
        savedCaptureCount,
      })
      markCandidate(deps, {
        crawlSessionId: input.crawlSessionId,
        candidateId: input.candidateId,
        snapshotId: input.snapshotId,
        workflowState: 'retry_needed',
        reason,
      })
      deps.appendCrawlSessionEvent(
        input.crawlSessionId,
        'ai_provider_unavailable',
        reason,
        buildPerVideoEventData(input, retryResult),
      )
      deps.appendCrawlSessionEvent(
        input.crawlSessionId,
        'evidence_gate_blocked',
        `Evidence gate blocked ${input.platformVideoId}: ${reason}`,
        buildPerVideoEventData(input, retryResult),
      )
      emitCandidateState(deps, {
        crawlSessionId: input.crawlSessionId,
        evidenceInput: input,
        workflowState: 'retry_needed',
        ocrStatus: retryResult.ocrStatus,
        analysisStatus: retryResult.analysisStatus,
        decision: retryResult.decision,
        decisionReason: retryResult.decisionReason,
        evidenceCompleteness: retryResult.evidenceCompleteness,
        providerFailureKind: retryResult.providerFailureKind,
      })
      return retryResult
    }
  } else {
    deps.appendCrawlSessionEvent(
      input.crawlSessionId,
      'analysis_started',
      `AI analysis started for ${input.platformVideoId}.`,
      buildPerVideoEventData(input, {
        workflowState: 'enriching',
        ocrStatus,
        analysisStatus: 'pending',
        savedVideoFrameCount,
        savedCaptureCount,
      }),
    )

    const aiResult = await deps.runAiAnalysis({
      mode: input.aiProviderMode,
      analysisProfile: input.analysisProfile ?? null,
      video: {
        platformVideoId: input.video.platformVideoId,
        url: input.video.url,
        authorHandle: input.video.authorHandle,
        caption: input.video.caption,
        durationSeconds: input.video.durationSeconds,
        publishTimestamp: input.video.publishTimestamp,
      },
      keywordContext: input.keywordContext,
      frames: ocrFrames.filter((frame) => frame.captureScope === 'video_frame'),
    })

    if (aiResult.analysisStatus === 'failed') {
      const failureKind = classifyAiProviderFailure(aiResult.failureReason)
      const reason = aiResult.failureReason ?? 'Unknown AI analysis failure.'
      const retryResult = buildRetryResult({
        evidenceInput: input,
        ocrStatus,
        analysisStatus: 'failed',
        reason,
        providerFailureKind: failureKind,
        savedVideoFrameCount,
        savedCaptureCount,
      })
      saveAnalysis(deps, {
        videoId: input.videoId,
        snapshotId: input.snapshotId,
        analysisProfile: input.analysisProfile,
        aiResult,
        derived: retryResult,
      })
      deps.appendCrawlSessionEvent(
        input.crawlSessionId,
        'analysis_failed',
        `AI analysis failed for ${input.platformVideoId}: ${reason}`,
        buildPerVideoEventData(input, retryResult),
      )

      markCandidate(deps, {
        crawlSessionId: input.crawlSessionId,
        candidateId: input.candidateId,
        snapshotId: input.snapshotId,
        workflowState: 'retry_needed',
        reason,
      })

      if (input.requireAi) {
        deps.appendCrawlSessionEvent(
          input.crawlSessionId,
          providerFailureEventType(failureKind),
          `AI gate failed for ${input.platformVideoId}: ${reason}`,
          buildPerVideoEventData(input, retryResult),
        )
        deps.appendCrawlSessionEvent(
          input.crawlSessionId,
          'evidence_gate_blocked',
          `Evidence gate blocked ${input.platformVideoId}: ${reason}`,
          buildPerVideoEventData(input, retryResult),
        )
      }

      emitCandidateState(deps, {
        crawlSessionId: input.crawlSessionId,
        evidenceInput: input,
        workflowState: 'retry_needed',
        ocrStatus: retryResult.ocrStatus,
        analysisStatus: retryResult.analysisStatus,
        decision: retryResult.decision,
        decisionReason: retryResult.decisionReason,
        evidenceCompleteness: retryResult.evidenceCompleteness,
        providerFailureKind: retryResult.providerFailureKind,
      })
      return retryResult
    } else {
      const successDecision: Pick<
        PerVideoEvidenceResult,
        'decision' | 'decisionReason' | 'evidenceCompleteness' | 'providerFailureKind' | 'canAdvance'
      > = {
        decision: 'ready_for_review',
        decisionReason: 'Evidence package is ready for manual review.',
        evidenceCompleteness: 'complete',
        providerFailureKind: null,
        canAdvance: true,
      }
      saveAnalysis(deps, {
        videoId: input.videoId,
        snapshotId: input.snapshotId,
        analysisProfile: input.analysisProfile,
        aiResult,
        derived: successDecision,
      })
      deps.appendCrawlSessionEvent(
        input.crawlSessionId,
        'analysis_completed',
        `AI analysis completed for ${input.platformVideoId} via ${aiResult.providerLabel ?? aiResult.providerMode}.`,
        buildPerVideoEventData(input, {
          workflowState: 'enriching',
          ocrStatus,
          analysisStatus: 'completed',
          decision: 'ready_for_review',
          decisionReason: successDecision.decisionReason,
          evidenceCompleteness: 'complete',
          savedVideoFrameCount,
          savedCaptureCount,
        }),
      )
    }
  }

  const readyReason = 'Evidence package is ready for manual review.'
  markCandidate(deps, {
    crawlSessionId: input.crawlSessionId,
    candidateId: input.candidateId,
    snapshotId: input.snapshotId,
    workflowState: 'ready_for_review',
    reason: readyReason,
  })

  const result: PerVideoEvidenceResult = {
    candidateWorkflowState: 'ready_for_review',
    ocrStatus,
    analysisStatus: input.aiProviderMode === 'off' ? 'skipped' : 'completed',
    decision: 'ready_for_review',
    decisionReason: readyReason,
    evidenceCompleteness: 'complete',
    providerFailureKind: null,
    canAdvance: true,
    snapshotId: input.snapshotId,
    savedVideoFrameCount,
    savedCaptureCount,
  }

  emitCandidateState(deps, {
    crawlSessionId: input.crawlSessionId,
    evidenceInput: input,
    workflowState: 'ready_for_review',
    ocrStatus,
    analysisStatus: result.analysisStatus,
    decision: result.decision,
    decisionReason: result.decisionReason,
    evidenceCompleteness: result.evidenceCompleteness,
    providerFailureKind: result.providerFailureKind,
  })

  return result
}
