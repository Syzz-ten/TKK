import type { VideoSnapshot } from '@/lib/types'

export interface GrowthMetrics {
  viewDelta: number | null
  viewRatio: number | null
  likeDelta: number | null
  commentDelta: number | null
  favoriteDelta: number | null
}

function emptyGrowthMetrics(): GrowthMetrics {
  return {
    viewDelta: null,
    viewRatio: null,
    likeDelta: null,
    commentDelta: null,
    favoriteDelta: null,
  }
}

export function normalizeFrameTimestamps(rawValue: string): number[] {
  const numbers = rawValue
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => Number.isFinite(value) && value >= 0)

  return [...new Set(numbers)].sort((left, right) => left - right)
}

export function shouldSkipHeavyProcessing(
  durationSeconds: number | null | undefined,
  maxDurationSeconds: number,
): boolean {
  if (durationSeconds == null) {
    return false
  }

  return durationSeconds > maxDurationSeconds
}

export function computeGrowthMetrics(
  previousSnapshot: VideoSnapshot | null,
  latestSnapshot: VideoSnapshot | null,
): GrowthMetrics {
  if (!latestSnapshot) {
    return emptyGrowthMetrics()
  }

  if (!previousSnapshot) {
    return emptyGrowthMetrics()
  }

  const previousViews = previousSnapshot?.viewCount ?? null
  const latestViews = latestSnapshot.viewCount ?? null
  const previousLikes = previousSnapshot?.likeCount ?? null
  const latestLikes = latestSnapshot.likeCount ?? null
  const previousComments = previousSnapshot?.commentCount ?? null
  const latestComments = latestSnapshot.commentCount ?? null
  const previousFavorites = previousSnapshot?.favoriteCount ?? null
  const latestFavorites = latestSnapshot.favoriteCount ?? null

  const viewDelta =
    previousViews == null || latestViews == null ? null : latestViews - previousViews
  const viewRatio =
    previousViews == null || latestViews == null || previousViews <= 0
      ? null
      : Number((latestViews / previousViews).toFixed(2))
  const likeDelta =
    previousLikes == null || latestLikes == null ? null : latestLikes - previousLikes
  const commentDelta =
    previousComments == null || latestComments == null
      ? null
      : latestComments - previousComments
  const favoriteDelta =
    previousFavorites == null || latestFavorites == null
      ? null
      : latestFavorites - previousFavorites

  return {
    viewDelta,
    viewRatio,
    likeDelta,
    commentDelta,
    favoriteDelta,
  }
}

export function formatMetric(value: number | null): string {
  if (value == null) {
    return '—'
  }

  return Intl.NumberFormat('en-US').format(value)
}

export function formatPositiveDelta(value: number | null): string | null {
  if (value == null || value <= 0) {
    return null
  }

  return `+${formatMetric(value)}`
}
