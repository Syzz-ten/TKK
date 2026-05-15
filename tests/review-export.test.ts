import { it } from 'node:test'
import assert from 'node:assert/strict'

import { buildReviewExportCsv, filterReviewRows } from '@/lib/domain/review-export'
import type { ReviewVideoRow } from '@/lib/types'

function makeVideoRow(overrides: Partial<ReviewVideoRow> = {}): ReviewVideoRow {
  return {
    id: 'video-1',
    platformVideoId: '1234567890',
    url: 'https://www.tiktok.com/@demo/video/1234567890',
    authorHandle: 'demo',
    authorAccountId: null,
    caption: 'caption, with comma',
    durationSeconds: 12,
    publishTimestamp: '2026-04-09T00:00:00.000Z',
    firstSeenAt: '2026-04-09T00:00:00.000Z',
    lastSeenAt: '2026-04-09T00:00:00.000Z',
    lastAccessState: 'active',
    createdAt: '2026-04-09T00:00:00.000Z',
    updatedAt: '2026-04-09T00:00:00.000Z',
    latestSnapshot: {
      id: 'snapshot-latest',
      videoId: 'video-1',
      crawlSessionId: 'crawl-1',
      snapshotTimestamp: '2026-04-09T00:00:00.000Z',
      viewCount: 200,
      likeCount: 20,
      commentCount: 5,
      favoriteCount: null,
      shareCount: null,
      accessState: 'active',
      statusReason: null,
      url: 'https://www.tiktok.com/@demo/video/1234567890',
    },
    previousSnapshot: {
      id: 'snapshot-prev',
      videoId: 'video-1',
      crawlSessionId: 'crawl-0',
      snapshotTimestamp: '2026-04-08T00:00:00.000Z',
      viewCount: 100,
      likeCount: 10,
      commentCount: 2,
      favoriteCount: null,
      shareCount: null,
      accessState: 'active',
      statusReason: null,
      url: 'https://www.tiktok.com/@demo/video/1234567890',
    },
    evidenceTags: ['pregnant'],
    manualTags: ['keeper'],
    systemTags: ['ai_generated'],
    latestFrameTexts: ['Frame 1: hello'],
    latestFrameCaptures: [],
    latestPageContextCapture: null,
    latestAiAnalysis: {
      id: 'analysis-1',
      videoId: 'video-1',
      snapshotId: 'snapshot-latest',
      providerMode: 'local',
      providerLabel: 'Local llama.cpp',
      analysisStatus: 'completed',
      isRealPerson: true,
      isRealisticStyle: true,
      sceneSummary: 'scene',
      visibleActions: ['talking'],
      containsProduct: false,
      containsBaby: false,
      containsTextOverlay: true,
      isAiGenerated: true,
      matchedTerms: ['pregnant'],
      evidenceSources: ['overlay_text'],
      rawResultJson: '{}',
      failureReason: null,
      analysisProfileId: null,
      analysisProfileName: null,
      analysisProfileSnapshotJson: null,
      createdAt: '2026-04-09T00:00:00.000Z',
    },
    latestEvaluation: null,
    latestTaskCandidate: null,
    ...overrides,
  }
}

it('buildReviewExportCsv escapes commas and includes headers', () => {
  const csv = buildReviewExportCsv([makeVideoRow()])
  assert.match(csv, /视频ID,视频链接,作者/)
  assert.match(csv, /"caption, with comma"/)
})

it('filterReviewRows respects ai and evaluation filters', () => {
  const accepted = makeVideoRow({
    latestEvaluation: {
      id: 'eval-1',
      videoId: 'video-1',
      snapshotId: 'snapshot-latest',
      aiAnalysisId: 'analysis-1',
      keywordContext: 'pregnancy',
      providerMode: 'local',
      providerLabel: 'Local llama.cpp',
      evaluationStatus: 'accepted',
      reviewerNote: null,
      createdAt: '2026-04-09T00:00:00.000Z',
    },
  })
  const rejected = makeVideoRow({
    id: 'video-2',
    platformVideoId: '2',
    latestAiAnalysis: {
      ...makeVideoRow().latestAiAnalysis!,
      id: 'analysis-2',
      videoId: 'video-2',
      isAiGenerated: false,
    },
    latestEvaluation: {
      id: 'eval-2',
      videoId: 'video-2',
      snapshotId: 'snapshot-latest',
      aiAnalysisId: 'analysis-2',
      keywordContext: 'pregnancy',
      providerMode: 'local',
      providerLabel: 'Local llama.cpp',
      evaluationStatus: 'rejected',
      reviewerNote: null,
      createdAt: '2026-04-09T00:00:00.000Z',
    },
  })

  assert.equal(filterReviewRows([accepted, rejected], 'only_ai', 'all').length, 1)
  assert.equal(filterReviewRows([accepted, rejected], 'all', 'accepted').length, 1)
  assert.equal(filterReviewRows([accepted, rejected], 'hide_ai', 'rejected').length, 1)
})
