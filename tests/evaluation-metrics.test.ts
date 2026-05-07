import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  getLatestEvaluationStatus,
  matchesEvaluationProviderFilter,
  matchesEvaluationStatusFilter,
  normalizeEvaluationProviderFilter,
  normalizeEvaluationStatusFilter,
  summarizeEvaluationRows,
} from '@/lib/domain/evaluation-metrics'
import type { ReviewVideoRow } from '@/lib/types'

function makeVideo(overrides: Partial<ReviewVideoRow> = {}): ReviewVideoRow {
  return {
    id: 'video-1',
    platformVideoId: '123',
    url: 'https://www.tiktok.com/@demo/video/123',
    authorHandle: 'demo',
    authorAccountId: null,
    caption: 'caption',
    durationSeconds: 12,
    publishTimestamp: null,
    firstSeenAt: '2026-04-03T00:00:00.000Z',
    lastSeenAt: '2026-04-03T00:00:00.000Z',
    lastAccessState: 'active',
    createdAt: '2026-04-03T00:00:00.000Z',
    updatedAt: '2026-04-03T00:00:00.000Z',
    latestSnapshot: null,
    previousSnapshot: null,
    evidenceTags: [],
    manualTags: [],
    systemTags: [],
    latestFrameTexts: [],
    latestFrameCaptures: [],
    latestPageContextCapture: null,
    latestAiAnalysis: null,
    latestEvaluation: null,
    latestTaskCandidate: null,
    ...overrides,
  }
}

describe('summarizeEvaluationRows', () => {
  it('counts evaluated, unevaluated, and likely-ai-generated rows', () => {
    const videos = [
      makeVideo({ latestEvaluation: { id: 'e1', videoId: 'video-1', snapshotId: null, aiAnalysisId: null, keywordContext: 'pregnancy', providerMode: 'local', providerLabel: 'local', evaluationStatus: 'accepted', reviewerNote: null, createdAt: '2026-04-03T01:00:00.000Z' } }),
      makeVideo({ id: 'video-2', platformVideoId: '456', latestEvaluation: { id: 'e2', videoId: 'video-2', snapshotId: null, aiAnalysisId: null, keywordContext: 'pregnancy', providerMode: 'cloud', providerLabel: 'cloud', evaluationStatus: 'rejected', reviewerNote: null, createdAt: '2026-04-03T01:00:00.000Z' }, latestAiAnalysis: { id: 'a1', videoId: 'video-2', snapshotId: null, providerMode: 'cloud', providerLabel: 'cloud', analysisStatus: 'completed', isRealPerson: true, isRealisticStyle: true, sceneSummary: 'scene', visibleActions: [], containsProduct: false, containsBaby: false, containsTextOverlay: true, isAiGenerated: true, matchedTerms: [], evidenceSources: [], rawResultJson: null, failureReason: null, createdAt: '2026-04-03T01:00:00.000Z' } }),
      makeVideo({ id: 'video-3', platformVideoId: '789', latestEvaluation: { id: 'e3', videoId: 'video-3', snapshotId: null, aiAnalysisId: null, keywordContext: 'pregnancy', providerMode: 'local', providerLabel: 'local', evaluationStatus: 'uncertain', reviewerNote: null, createdAt: '2026-04-03T01:00:00.000Z' } }),
      makeVideo({ id: 'video-4', platformVideoId: '999' }),
    ]

    const summary = summarizeEvaluationRows(videos)

    assert.deepEqual(summary, {
      total: 4,
      evaluated: 3,
      unevaluated: 1,
      accepted: 1,
      rejected: 1,
      uncertain: 1,
      likelyAiGenerated: 1,
    })
  })
})

describe('evaluation metric helpers', () => {
  it('normalizes status and provider filters safely', () => {
    assert.equal(normalizeEvaluationStatusFilter('accepted'), 'accepted')
    assert.equal(normalizeEvaluationStatusFilter('weird'), 'all')
    assert.equal(normalizeEvaluationProviderFilter('cloud'), 'cloud')
    assert.equal(normalizeEvaluationProviderFilter('weird'), 'all')
  })

  it('matches status and provider filters against a video row', () => {
    const video = makeVideo({
      latestEvaluation: { id: 'e1', videoId: 'video-1', snapshotId: null, aiAnalysisId: null, keywordContext: 'pregnancy', providerMode: 'local', providerLabel: 'local', evaluationStatus: 'accepted', reviewerNote: null, createdAt: '2026-04-03T01:00:00.000Z' },
      latestAiAnalysis: { id: 'a1', videoId: 'video-1', snapshotId: null, providerMode: 'local', providerLabel: 'local', analysisStatus: 'completed', isRealPerson: true, isRealisticStyle: true, sceneSummary: 'scene', visibleActions: [], containsProduct: false, containsBaby: false, containsTextOverlay: true, isAiGenerated: false, matchedTerms: [], evidenceSources: [], rawResultJson: null, failureReason: null, createdAt: '2026-04-03T01:00:00.000Z' },
    })

    assert.equal(matchesEvaluationStatusFilter(video, 'accepted'), true)
    assert.equal(matchesEvaluationStatusFilter(video, 'rejected'), false)
    assert.equal(matchesEvaluationProviderFilter(video, 'local'), true)
    assert.equal(matchesEvaluationProviderFilter(video, 'cloud'), false)
    assert.equal(getLatestEvaluationStatus(video), 'accepted')
  })
})


