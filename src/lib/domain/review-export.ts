import { computeGrowthMetrics, formatMetric } from '@/lib/domain/video-metrics'
import type { AnalysisEvaluationStatus, ReviewVideoRow } from '@/lib/types'

export type ExportAiFilter = 'all' | 'only_ai' | 'hide_ai'
export type ExportEvaluationFilter = 'all' | 'unevaluated' | AnalysisEvaluationStatus

function escapeCsvCell(value: string) {
  if (/[",\r\n]/.test(value)) {
    return '"' + value.replace(/"/g, '""') + '"'
  }

  return value
}

function formatNullableMetric(value: number | null | undefined) {
  return value == null ? '' : formatMetric(value)
}

export function filterReviewRows(
  videos: ReviewVideoRow[],
  aiFilter: ExportAiFilter,
  evaluationFilter: ExportEvaluationFilter,
) {
  return videos.filter((video) => {
    const isAiGenerated = video.latestAiAnalysis?.isAiGenerated ?? null
    const latestEvaluation = video.latestEvaluation?.evaluationStatus ?? null

    if (aiFilter === 'only_ai' && isAiGenerated !== true) {
      return false
    }

    if (aiFilter === 'hide_ai' && isAiGenerated === true) {
      return false
    }

    if (evaluationFilter === 'unevaluated' && latestEvaluation !== null) {
      return false
    }

    if (
      (evaluationFilter === 'accepted' || evaluationFilter === 'rejected' || evaluationFilter === 'uncertain') &&
      latestEvaluation !== evaluationFilter
    ) {
      return false
    }

    return true
  })
}

export function buildReviewExportCsv(videos: ReviewVideoRow[]) {
  const header = [
    '视频ID',
    '视频链接',
    '作者',
    '文案',
    '时长秒',
    '访问状态',
    '发布时间',
    '最新播放',
    '播放增量',
    '播放倍率',
    '最新点赞',
    '最新评论',
    '疑似AI生成',
    'AI命中词',
    'AI证据来源',
    '关键帧文案',
    '整页上下文文案',
    '人工评测',
    '证据标签',
    '人工标签',
    '系统标签',
  ]

  const rows = videos.map((video) => {
    const growth = computeGrowthMetrics(video.previousSnapshot, video.latestSnapshot)
    return [
      video.platformVideoId,
      video.url,
      video.authorHandle ? `@${video.authorHandle}` : '',
      video.caption ?? '',
      video.durationSeconds == null ? '' : String(video.durationSeconds),
      video.lastAccessState,
      video.publishTimestamp ?? '',
      formatNullableMetric(video.latestSnapshot?.viewCount),
      formatNullableMetric(growth.viewDelta),
      growth.viewRatio ?? '',
      formatNullableMetric(video.latestSnapshot?.likeCount),
      formatNullableMetric(video.latestSnapshot?.commentCount),
      video.latestAiAnalysis?.isAiGenerated == null ? '' : video.latestAiAnalysis.isAiGenerated ? '是' : '否',
      (video.latestAiAnalysis?.matchedTerms ?? []).join(' | '),
      (video.latestAiAnalysis?.evidenceSources ?? []).join(' | '),
      video.latestFrameTexts.join(' | '),
      video.latestPageContextCapture?.overlayText && video.latestPageContextCapture.overlayText !== 'none'
        ? video.latestPageContextCapture.overlayText
        : '',
      video.latestEvaluation?.evaluationStatus ?? '',
      video.evidenceTags.join(' | '),
      video.manualTags.join(' | '),
      video.systemTags.join(' | '),
    ]
  })

  return [header, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(String(cell ?? ''))).join(','))
    .join('\r\n')
}
