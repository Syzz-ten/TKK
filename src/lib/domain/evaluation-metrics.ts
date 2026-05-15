import type { AnalysisEvaluationStatus, ReviewVideoRow } from '@/lib/types'

export type EvaluationStatusFilter = 'all' | 'accepted' | 'rejected' | 'uncertain' | 'unevaluated'
export type EvaluationProviderFilter = 'all' | 'local' | 'cloud' | 'none'
export type EvaluationTaskFilter = 'all' | 'unassigned' | string

export interface EvaluationSummary {
  total: number
  evaluated: number
  unevaluated: number
  accepted: number
  rejected: number
  uncertain: number
  likelyAiGenerated: number
}

export function summarizeEvaluationRows(videos: ReviewVideoRow[]): EvaluationSummary {
  return videos.reduce<EvaluationSummary>(
    (summary, video) => {
      const status = video.latestEvaluation?.evaluationStatus ?? null
      const isAiGenerated = video.latestAiAnalysis?.isAiGenerated === true

      summary.total += 1
      summary.likelyAiGenerated += isAiGenerated ? 1 : 0

      if (status === 'accepted') {
        summary.evaluated += 1
        summary.accepted += 1
      } else if (status === 'rejected') {
        summary.evaluated += 1
        summary.rejected += 1
      } else if (status === 'uncertain') {
        summary.evaluated += 1
        summary.uncertain += 1
      } else {
        summary.unevaluated += 1
      }

      return summary
    },
    {
      total: 0,
      evaluated: 0,
      unevaluated: 0,
      accepted: 0,
      rejected: 0,
      uncertain: 0,
      likelyAiGenerated: 0,
    },
  )
}

export function matchesEvaluationStatusFilter(
  video: ReviewVideoRow,
  filter: EvaluationStatusFilter,
) {
  if (filter === 'all') {
    return true
  }

  const status = video.latestEvaluation?.evaluationStatus ?? null

  if (filter === 'unevaluated') {
    return status === null
  }

  return status === filter
}

export function matchesEvaluationProviderFilter(
  video: ReviewVideoRow,
  filter: EvaluationProviderFilter,
) {
  if (filter === 'all') {
    return true
  }

  const providerMode = video.latestAiAnalysis?.providerMode ?? null

  if (filter === 'none') {
    return providerMode === null
  }

  return providerMode === filter
}

export function matchesEvaluationTaskFilter(
  video: ReviewVideoRow,
  filter: EvaluationTaskFilter,
) {
  if (filter === 'all') {
    return true
  }

  const sourcingTaskId = video.latestTaskCandidate?.sourcingTaskId ?? null

  if (filter === 'unassigned') {
    return sourcingTaskId === null
  }

  return sourcingTaskId === filter
}

export function normalizeEvaluationStatusFilter(value: string): EvaluationStatusFilter {
  if (
    value === 'accepted' ||
    value === 'rejected' ||
    value === 'uncertain' ||
    value === 'unevaluated'
  ) {
    return value
  }

  return 'all'
}

export function normalizeEvaluationProviderFilter(value: string): EvaluationProviderFilter {
  if (value === 'local' || value === 'cloud' || value === 'none') {
    return value
  }

  return 'all'
}

export function normalizeEvaluationTaskFilter(value: string, availableTaskIds: Set<string>): EvaluationTaskFilter {
  if (value === 'unassigned') {
    return value
  }

  if (availableTaskIds.has(value)) {
    return value
  }

  return 'all'
}

export function getLatestEvaluationStatus(video: ReviewVideoRow): AnalysisEvaluationStatus | null {
  return video.latestEvaluation?.evaluationStatus ?? null
}
