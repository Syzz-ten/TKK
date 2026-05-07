import type { CrawlSessionEvent, CrawlSessionEventData } from '@/lib/types'

const orderedEvidenceEventTypes = [
  'video_stability_passed',
  'candidate_recorded',
  'evidence_capture_started',
  'captured_frames',
  'ocr_completed',
  'ocr_failed',
  'ocr_skipped',
  'analysis_started',
  'analysis_completed',
  'analysis_failed',
  'candidate_ready_for_review',
  'candidate_triaged_out',
  'candidate_retry_needed',
  'advance_requested',
  'advanced_video',
] as const

const supplementalPerVideoEventTypes = ['advance_failed'] as const

type OrderedEvidenceEventType = (typeof orderedEvidenceEventTypes)[number]
type SupplementalPerVideoEventType = (typeof supplementalPerVideoEventTypes)[number]

const eventOrder: Record<OrderedEvidenceEventType, number> = Object.fromEntries(
  orderedEvidenceEventTypes.map((eventType, index) => [eventType, index]),
) as Record<OrderedEvidenceEventType, number>

export interface AuditablePerVideoEventKey {
  platformVideoId: string
  candidateId: string
  snapshotId: string
}

export interface PerVideoEventAuditRecord extends AuditablePerVideoEventKey {
  eventTypes: string[]
  auditable: boolean
  hasAdvanceAfterEvidenceClosure: boolean
  hasCapturedFramesBeforeAdvance: boolean
  hasOcrResultBeforeAdvance: boolean
  hasAnalysisResultBeforeAdvance: boolean
  hasCandidateFinalStateBeforeAdvance: boolean
  firstAdvanceIndex: number | null
  latestWorkflowState: string | null
  advanceFailedCount: number
  terminalAdvanceOutcome: 'advanced' | 'advance_failed' | 'incomplete'
  supersededByLaterAdvance: boolean
  countsTowardAcceptance: boolean
}

function readStringField(eventData: CrawlSessionEventData | null | undefined, key: string) {
  const value = eventData?.[key]
  return typeof value === 'string' && value.trim() ? value : null
}

function isAuditableEvidenceEvent(eventType: string) {
  return (
    orderedEvidenceEventTypes.includes(eventType as OrderedEvidenceEventType) ||
    supplementalPerVideoEventTypes.includes(eventType as SupplementalPerVideoEventType)
  )
}

export function getPerVideoAuditKey(event: CrawlSessionEvent): AuditablePerVideoEventKey | null {
  if (!isAuditableEvidenceEvent(event.eventType)) {
    return null
  }

  const platformVideoId = readStringField(event.eventData, 'platformVideoId')
  const candidateId = readStringField(event.eventData, 'candidateId')
  const snapshotId = readStringField(event.eventData, 'snapshotId')

  if (!platformVideoId || !candidateId || !snapshotId) {
    return null
  }

  return {
    platformVideoId,
    candidateId,
    snapshotId,
  }
}

function buildGroupKey(key: AuditablePerVideoEventKey) {
  return `${key.candidateId}::${key.platformVideoId}::${key.snapshotId}`
}

export function auditPerVideoEventSequence(events: CrawlSessionEvent[]): PerVideoEventAuditRecord[] {
  const grouped = new Map<
    string,
    {
      key: AuditablePerVideoEventKey
      events: CrawlSessionEvent[]
    }
  >()
  const candidateVideoGroups = new Map<string, Array<{ snapshotId: string; events: CrawlSessionEvent[] }>>()

  for (const event of events) {
    const key = getPerVideoAuditKey(event)
    if (!key) {
      continue
    }

    const snapshotGroupKey = buildGroupKey(key)
    const existing = grouped.get(snapshotGroupKey)
    if (existing) {
      existing.events.push(event)
      continue
    }

    grouped.set(snapshotGroupKey, {
      key,
      events: [event],
    })
  }

  for (const { key, events: groupedEvents } of grouped.values()) {
    const candidateVideoKey = `${key.candidateId}::${key.platformVideoId}`
    const existing = candidateVideoGroups.get(candidateVideoKey)
    const snapshotGroup = {
      snapshotId: key.snapshotId,
      events: groupedEvents,
    }
    if (existing) {
      existing.push(snapshotGroup)
      continue
    }

    candidateVideoGroups.set(candidateVideoKey, [snapshotGroup])
  }

  return [...grouped.values()].map(({ key, events: groupedEvents }) => {
    const eventTypes = groupedEvents.map((event) => event.eventType)
    const firstAdvanceIndex = eventTypes.findIndex((eventType) => eventType === 'advanced_video')
    const advanceIndex = firstAdvanceIndex >= 0 ? firstAdvanceIndex : null
    const advanceFailedCount = eventTypes.filter((eventType) => eventType === 'advance_failed').length

    const indexBeforeAdvance = (eventType: string) => {
      const foundIndex = eventTypes.findIndex((candidateEventType) => candidateEventType === eventType)
      if (foundIndex < 0) {
        return false
      }

      if (advanceIndex === null) {
        return true
      }

      return foundIndex < advanceIndex
    }

    const hasOcrResultBeforeAdvance =
      indexBeforeAdvance('ocr_completed') || indexBeforeAdvance('ocr_failed') || indexBeforeAdvance('ocr_skipped')
    const hasAnalysisResultBeforeAdvance =
      indexBeforeAdvance('analysis_completed') || indexBeforeAdvance('analysis_failed')
    const hasCandidateFinalStateBeforeAdvance =
      indexBeforeAdvance('candidate_ready_for_review') ||
      indexBeforeAdvance('candidate_triaged_out') ||
      indexBeforeAdvance('candidate_retry_needed')

    let isOrdered = true
    let lastSeenOrder = -1
    for (const eventType of eventTypes) {
      if (!isAuditableEvidenceEvent(eventType)) {
        continue
      }

      const currentOrder = eventOrder[eventType as OrderedEvidenceEventType]
      if (currentOrder < lastSeenOrder) {
        isOrdered = false
        break
      }

      lastSeenOrder = currentOrder
    }

    const terminalAdvanceOutcome: PerVideoEventAuditRecord['terminalAdvanceOutcome'] =
      advanceIndex !== null ? 'advanced' : advanceFailedCount > 0 ? 'advance_failed' : 'incomplete'

    const candidateVideoKey = `${key.candidateId}::${key.platformVideoId}`
    const siblingRecords = (candidateVideoGroups.get(candidateVideoKey) ?? [])
      .slice()
      .sort((left, right) => {
        const leftCreatedAt = left.events[0]?.createdAt ?? ''
        const rightCreatedAt = right.events[0]?.createdAt ?? ''
        return leftCreatedAt.localeCompare(rightCreatedAt)
      })
    const currentSiblingIndex = siblingRecords.findIndex((record) => record.snapshotId === key.snapshotId)
    const laterSiblingHasAdvance = siblingRecords
      .slice(currentSiblingIndex + 1)
      .some((record) => record.events.some((event) => event.eventType === 'advanced_video'))
    const supersededByLaterAdvance = terminalAdvanceOutcome === 'advance_failed' && laterSiblingHasAdvance

    const hasAdvanceAfterEvidenceClosure =
      advanceIndex !== null &&
      isOrdered &&
      indexBeforeAdvance('captured_frames') &&
      hasOcrResultBeforeAdvance &&
      hasAnalysisResultBeforeAdvance &&
      hasCandidateFinalStateBeforeAdvance &&
      indexBeforeAdvance('advance_requested')

    return {
      ...key,
      eventTypes,
      auditable: true,
      hasAdvanceAfterEvidenceClosure,
      hasCapturedFramesBeforeAdvance: indexBeforeAdvance('captured_frames'),
      hasOcrResultBeforeAdvance,
      hasAnalysisResultBeforeAdvance,
      hasCandidateFinalStateBeforeAdvance,
      firstAdvanceIndex: advanceIndex,
      latestWorkflowState: readStringField(groupedEvents.at(-1)?.eventData ?? null, 'workflowState'),
      advanceFailedCount,
      terminalAdvanceOutcome,
      supersededByLaterAdvance,
      countsTowardAcceptance: !supersededByLaterAdvance,
    }
  })
}
