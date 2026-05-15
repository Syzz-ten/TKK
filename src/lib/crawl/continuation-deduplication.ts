import type { CandidateWorkflowState } from '@/lib/types'

export type ExistingTaskCandidateLookup = {
  candidateId: string | null
  videoId: string | null
  platformVideoId: string
  workflowState: CandidateWorkflowState | null
  stateReason: string | null
  latestCrawlSessionId: string | null
  lastSnapshotId: string | null
  belongsToSourcingTask: boolean
}

export type DuplicateVideoEncounterDecision =
  | {
      action: 'record_new'
      shouldCreateSnapshot: true
      shouldRunOcr: true
      shouldRunAi: true
      eventType: null
    }
  | {
      action: 'skip_existing'
      shouldCreateSnapshot: false
      shouldRunOcr: false
      shouldRunAi: false
      eventType: 'duplicate_video_skipped'
    }
  | {
      action: 'retry_existing'
      shouldCreateSnapshot: true
      shouldRunOcr: true
      shouldRunAi: true
      eventType: 'duplicate_video_retrying'
    }

const COMPLETED_DUPLICATE_STATES = new Set<CandidateWorkflowState>([
  'ready_for_review',
  'approved',
  'rejected',
  'triaged_out',
])

export function isCompletedDuplicateWorkflowState(
  workflowState: CandidateWorkflowState | null,
): workflowState is CandidateWorkflowState {
  return workflowState != null && COMPLETED_DUPLICATE_STATES.has(workflowState)
}

export function planDuplicateVideoEncounter(
  lookup: ExistingTaskCandidateLookup | null,
): DuplicateVideoEncounterDecision {
  if (!lookup?.belongsToSourcingTask || !lookup.candidateId) {
    return {
      action: 'record_new',
      shouldCreateSnapshot: true,
      shouldRunOcr: true,
      shouldRunAi: true,
      eventType: null,
    }
  }

  if (isCompletedDuplicateWorkflowState(lookup.workflowState)) {
    return {
      action: 'skip_existing',
      shouldCreateSnapshot: false,
      shouldRunOcr: false,
      shouldRunAi: false,
      eventType: 'duplicate_video_skipped',
    }
  }

  if (lookup.workflowState === 'retry_needed') {
    return {
      action: 'retry_existing',
      shouldCreateSnapshot: true,
      shouldRunOcr: true,
      shouldRunAi: true,
      eventType: 'duplicate_video_retrying',
    }
  }

  return {
    action: 'record_new',
    shouldCreateSnapshot: true,
    shouldRunOcr: true,
    shouldRunAi: true,
    eventType: null,
  }
}
