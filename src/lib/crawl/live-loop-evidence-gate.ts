import {
  appendCrawlSessionEvent,
  updateCrawlSessionStatus,
  updateSourcingTaskStatus,
} from '@/lib/repository'
import type { CrawlSessionEventData } from '@/lib/types'

import type { PerVideoEvidenceResult } from './per-video-evidence'

export interface LiveLoopEvidenceGateInput {
  crawlSessionId: string
  sourcingTaskId: string
  platformVideoId: string
  evidenceResult: PerVideoEvidenceResult
  advanceEventData: CrawlSessionEventData
}

export interface LiveLoopEvidenceGateDependencies {
  appendCrawlSessionEvent: typeof appendCrawlSessionEvent
  updateCrawlSessionStatus: typeof updateCrawlSessionStatus
  updateSourcingTaskStatus: typeof updateSourcingTaskStatus
}

export interface LiveLoopEvidenceGateDecision {
  shouldAdvance: boolean
  gateMessage: string | null
}

const defaultLiveLoopEvidenceGateDependencies: LiveLoopEvidenceGateDependencies = {
  appendCrawlSessionEvent,
  updateCrawlSessionStatus,
  updateSourcingTaskStatus,
}

export function applyLiveLoopEvidenceGate(
  input: LiveLoopEvidenceGateInput,
  dependencyOverrides: Partial<LiveLoopEvidenceGateDependencies> = {},
): LiveLoopEvidenceGateDecision {
  const deps: LiveLoopEvidenceGateDependencies = {
    ...defaultLiveLoopEvidenceGateDependencies,
    ...dependencyOverrides,
  }

  if (!input.evidenceResult.canAdvance) {
    const gateMessage = `Evidence gate blocked ${input.platformVideoId}: ${input.evidenceResult.decisionReason}`
    deps.updateCrawlSessionStatus(input.crawlSessionId, 'paused', {
      progressNote: gateMessage,
      lastErrorText: gateMessage,
      finished: true,
    })
    deps.updateSourcingTaskStatus(input.sourcingTaskId, 'active', {
      progressNote: gateMessage,
    })

    return {
      shouldAdvance: false,
      gateMessage,
    }
  }

  deps.appendCrawlSessionEvent(
    input.crawlSessionId,
    'advance_requested',
    `Evidence gate complete for ${input.platformVideoId}; requesting next video.`,
    input.advanceEventData,
  )

  return {
    shouldAdvance: true,
    gateMessage: null,
  }
}
