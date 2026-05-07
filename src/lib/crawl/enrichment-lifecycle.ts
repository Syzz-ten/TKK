export type EnrichmentSessionLossCode =
  | 'page_closed'
  | 'browser_disconnected'
  | 'context_closed_error'

export type EnrichmentSessionLossStage = 'before_start' | 'during_candidate'

export interface EnrichmentSessionAvailability {
  ok: boolean
  code: EnrichmentSessionLossCode | null
  message: string | null
}

export interface BacklogRecoveryExecutionPlan {
  queuedBacklogCount: number
  processBacklogFirst: boolean
  allowCollectionBeforeBacklog: boolean
  attemptContextRecoveryBeforeBacklog: boolean
}

export interface BacklogRecoveryResultPlan {
  emitEnrichmentSessionLost: boolean
  emitEnrichmentFailed: boolean
  untouchedBacklogState: 'queued' | 'none'
  inFlightCandidateState: 'retry_needed' | null
  emitQueuedCandidate: boolean
  emitAdvancedVideo: boolean
  clearedQueuedCount: number
}

export function getEnrichmentSessionAvailability(input: {
  pageClosed: boolean
  browserConnected: boolean | null
}): EnrichmentSessionAvailability {
  if (input.pageClosed) {
    return {
      ok: false,
      code: 'page_closed',
      message: 'The browser page used for collection is already closed, so enrichment cannot continue.',
    }
  }

  if (input.browserConnected === false) {
    return {
      ok: false,
      code: 'browser_disconnected',
      message: 'The browser context disconnected before queued candidates could finish enrichment.',
    }
  }

  return {
    ok: true,
    code: null,
    message: null,
  }
}

export function buildBacklogRecoveryExecutionPlan(input: {
  queuedBacklogCount: number
  availability: EnrichmentSessionAvailability
}): BacklogRecoveryExecutionPlan {
  const processBacklogFirst = input.queuedBacklogCount > 0

  return {
    queuedBacklogCount: input.queuedBacklogCount,
    processBacklogFirst,
    allowCollectionBeforeBacklog: !processBacklogFirst,
    attemptContextRecoveryBeforeBacklog: processBacklogFirst && !input.availability.ok,
  }
}

export function buildBacklogRecoveryResultPlan(input: {
  queuedBacklogCount: number
  processedCount: number
  remainingQueuedCount: number
  stage: EnrichmentSessionLossStage
  recovered: boolean
}): BacklogRecoveryResultPlan {
  if (input.recovered) {
    return {
      emitEnrichmentSessionLost: false,
      emitEnrichmentFailed: false,
      untouchedBacklogState: 'none',
      inFlightCandidateState: null,
      emitQueuedCandidate: false,
      emitAdvancedVideo: false,
      clearedQueuedCount: Math.max(0, input.queuedBacklogCount - input.remainingQueuedCount),
    }
  }

  return {
    emitEnrichmentSessionLost: true,
    emitEnrichmentFailed: false,
    untouchedBacklogState: 'queued',
    inFlightCandidateState: input.stage === 'during_candidate' ? 'retry_needed' : null,
    emitQueuedCandidate: false,
    emitAdvancedVideo: false,
    clearedQueuedCount: input.processedCount,
  }
}

export function isEnrichmentSessionLostError(error: unknown) {
  if (!(error instanceof Error)) {
    return false
  }

  const message = error.message.toLowerCase()

  return (
    message.includes('target page, context or browser has been closed') ||
    message.includes('browsercontext.newpage') ||
    message.includes('context closed') ||
    message.includes('browser has been closed') ||
    message.includes('target closed')
  )
}

export function buildEnrichmentSessionLostSummary(input: {
  stage: EnrichmentSessionLossStage
  code: EnrichmentSessionLossCode
  platformVideoId?: string | null
  processedCount: number
  remainingQueuedCount: number
  failureDetail?: string | null
}) {
  const targetLabel = input.platformVideoId ? `candidate ${input.platformVideoId}` : 'queued candidates'
  const detailSuffix = input.failureDetail ? ` Detail: ${input.failureDetail}` : ''

  if (input.stage === 'before_start') {
    const message = `Enrichment stopped before it could start because the browser session was lost (${input.code}). ${input.remainingQueuedCount} queued candidates were left untouched for a later retry.${detailSuffix}`

    return {
      runProgressNote: message,
      eventMessage: message,
      candidateStateReason: null,
    }
  }

  const message = `Enrichment lost browser control while processing ${targetLabel} (${input.code}). Processed candidates: ${input.processedCount}. Remaining queued candidates were left untouched: ${input.remainingQueuedCount}.${detailSuffix}`

  return {
    runProgressNote: message,
    eventMessage: message,
    candidateStateReason: `Browser session closed during enrichment for ${targetLabel}. Reopen the saved session and retry enrichment.`,
  }
}
