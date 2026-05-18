import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { refreshVideoMetricsAction } from '../src/lib/actions'
import { getDb, resetDbForTests } from '../src/lib/db'
import {
  createCrawlSession,
  createMetricRefreshSnapshot,
  createSessionProfile,
  createSourcingTask,
  getCandidateWorkflowStateByCandidateId,
  getReviewInsights,
  recordVideoEncounter,
  saveAnalysisEvaluation,
  saveAiAnalysis,
} from '../src/lib/repository'

type RedirectError = Error & { digest?: string }

function makeForm(entries: Record<string, string> = {}) {
  const formData = new FormData()

  for (const [key, value] of Object.entries(entries)) {
    formData.set(key, value)
  }

  return formData
}

function getRedirectTarget(error: unknown) {
  assert.ok(error instanceof Error)
  const digest = (error as RedirectError).digest
  if (!digest?.startsWith('NEXT_REDIRECT;')) {
    assert.fail(`Expected a Next redirect, received ${digest}. Message: ${error.message}`)
  }
  return digest.split(';')[2] ?? ''
}

async function expectRedirect(action: () => Promise<unknown>, expectedTarget: RegExp | string) {
  try {
    await action()
  } catch (error) {
    const target = getRedirectTarget(error)
    if (typeof expectedTarget === 'string') {
      assert.equal(target, expectedTarget)
    } else {
      assert.match(target, expectedTarget)
    }
    return target
  }

  assert.fail(`Expected redirect to ${expectedTarget}`)
}

async function withTempDatabase(fn: () => Promise<void> | void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-video-metric-refresh-test-'))

  try {
    process.chdir(tempDirectory)
    resetDbForTests()
    await fn()
  } finally {
    resetDbForTests()
    process.chdir(previousCwd)
    rmSync(tempDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
}

function createReadySession() {
  const result = createSessionProfile({
    name: 'Ready session',
    platformUsername: '@ready_session',
    browserEngine: 'chrome',
    notes: '',
  })
  assert.ok(result.session)
  getDb()
    .prepare(`
      UPDATE session_profiles
      SET login_state = 'ready',
        login_state_detail = 'playback_ready',
        login_state_message = 'Ready for metric refresh.'
      WHERE id = ?
    `)
    .run(result.session.id)
  return result.session
}

function createTaskRunAndCandidate() {
  const sourcingTaskId = createSourcingTask({
    sessionProfileId: null,
    presetId: null,
    keywordText: 'moms',
    approvedCountTarget: 20,
    collectedCountLimit: 50,
  })
  const crawlSessionId = createCrawlSession({
    sourcingTaskId,
    sessionProfileId: null,
    presetId: null,
    keywordText: 'moms',
    approvedCountTarget: 20,
    collectedCountLimit: 50,
    maxDurationSeconds: 25,
    sourceContext: 'keyword_player',
  })
  const recorded = recordVideoEncounter({
    crawlSessionId,
    keyword: 'moms',
    sourceType: 'keyword_player',
    platformVideoId: '7623123456789012345',
    url: 'https://www.tiktok.com/@creator/video/7623123456789012345',
    authorHandle: 'creator',
    authorAccountId: null,
    caption: 'caption',
    durationSeconds: 12,
    publishTimestamp: '2026-04-01T00:00:00.000Z',
    viewCount: 1000,
    likeCount: 100,
    commentCount: 10,
    favoriteCount: 5,
    shareCount: 1,
    accessState: 'active',
    statusReason: null,
  })

  return { sourcingTaskId, crawlSessionId, recorded }
}

test('metric refresh snapshots update growth without changing candidate workflow or collected counts', async () => {
  await withTempDatabase(() => {
    const { sourcingTaskId, recorded } = createTaskRunAndCandidate()
    const beforeTask = getDb()
      .prepare('SELECT collected_count FROM sourcing_tasks WHERE id = ?')
      .get(sourcingTaskId) as { collected_count: number }
    const beforeCandidate = getCandidateWorkflowStateByCandidateId(recorded.candidateId)
    assert.equal(beforeCandidate?.lastSnapshotId, recorded.snapshotId)

    const metricSnapshot = createMetricRefreshSnapshot({
      videoId: recorded.videoId,
      url: 'https://www.tiktok.com/@creator/video/7623123456789012345',
      likeCount: 150,
      commentCount: 13,
      favoriteCount: 9,
      accessState: 'active',
      statusReason: 'Metric refresh completed.',
    })

    const afterCandidate = getCandidateWorkflowStateByCandidateId(recorded.candidateId)
    const afterTask = getDb()
      .prepare('SELECT collected_count FROM sourcing_tasks WHERE id = ?')
      .get(sourcingTaskId) as { collected_count: number }
    const snapshotRow = getDb()
      .prepare('SELECT crawl_session_id, snapshot_timestamp FROM video_snapshots WHERE id = ?')
      .get(metricSnapshot.snapshotId) as { crawl_session_id: string | null; snapshot_timestamp: string }
    const reviewRow = getReviewInsights(1)[0]

    assert.equal(snapshotRow.crawl_session_id, null)
    assert.ok(snapshotRow.snapshot_timestamp)
    assert.equal(afterCandidate?.workflowState, beforeCandidate?.workflowState)
    assert.equal(afterCandidate?.lastSnapshotId, recorded.snapshotId)
    assert.equal(afterTask.collected_count, beforeTask.collected_count)
    assert.equal(reviewRow?.latestSnapshot?.id, metricSnapshot.snapshotId)
    assert.equal(reviewRow?.previousSnapshot?.id, recorded.snapshotId)
    assert.equal(reviewRow?.growth.likeDelta, 50)
    assert.equal(reviewRow?.growth.commentDelta, 3)
    assert.equal(reviewRow?.growth.favoriteDelta, 4)
  })
})

test('manual evaluation keeps evidence snapshot binding when a metric-only snapshot is newest', async () => {
  await withTempDatabase(async () => {
    const { recorded } = createTaskRunAndCandidate()
    saveAiAnalysis({
      videoId: recorded.videoId,
      snapshotId: recorded.snapshotId,
      providerMode: 'local',
      providerLabel: 'Local',
      analysisStatus: 'completed',
      isRealPerson: true,
      isRealisticStyle: true,
      sceneSummary: 'scene',
      visibleActions: [],
      containsProduct: false,
      containsBaby: false,
      containsTextOverlay: true,
      isAiGenerated: false,
      matchedTerms: ['moms'],
      evidenceSources: ['ocr'],
      rawResultJson: '{}',
      failureReason: null,
    })
    const metricSnapshot = createMetricRefreshSnapshot({
      videoId: recorded.videoId,
      url: 'https://www.tiktok.com/@creator/video/7623123456789012345',
      likeCount: 151,
      commentCount: 14,
      favoriteCount: 10,
      accessState: 'active',
      statusReason: 'Metric refresh completed.',
    })

    saveAnalysisEvaluation({
      videoId: recorded.videoId,
      candidateId: recorded.candidateId,
      evaluationStatus: 'accepted',
      reviewerNote: null,
    })

    const candidate = getCandidateWorkflowStateByCandidateId(recorded.candidateId)
    const reviewRow = getReviewInsights(1)[0]
    assert.equal(candidate?.workflowState, 'approved')
    assert.equal(candidate?.lastSnapshotId, recorded.snapshotId)
    assert.notEqual(candidate?.lastSnapshotId, metricSnapshot.snapshotId)
    assert.equal(reviewRow?.latestSnapshot?.id, metricSnapshot.snapshotId)
    assert.equal(reviewRow?.previousSnapshot?.id, recorded.snapshotId)
  })
})

test('metric refresh action keeps the original source URL when extracted metrics carry no video URL', async () => {
  await withTempDatabase(async () => {
    const { recorded } = createTaskRunAndCandidate()
    createReadySession()
    let temporaryPageClosed = false

    await expectRedirect(
      () =>
        refreshVideoMetricsAction(
          makeForm({
            videoId: recorded.videoId,
            returnTo: '/videos?aiFilter=all',
          }),
          {
            launchSessionBrowser: async () => ({
              context: {
                newPage: async () => ({
                  goto: async () => null,
                  waitForTimeout: async () => null,
                  isClosed: () => temporaryPageClosed,
                  close: async () => {
                    temporaryPageClosed = true
                  },
                }),
              },
            }),
            extractTikTokVisibleMetrics: async () => ({
              url: null,
              likeCount: 200,
              commentCount: 20,
              favoriteCount: 12,
            }),
          },
        ),
      '/videos?aiFilter=all',
    )

    const latestSnapshot = getReviewInsights(1)[0]?.latestSnapshot
    const videoRow = getDb().prepare('SELECT url FROM videos WHERE id = ?').get(recorded.videoId) as
      | { url: string | null }
      | undefined

    assert.equal(temporaryPageClosed, true)
    assert.equal(latestSnapshot?.url, 'https://www.tiktok.com/@creator/video/7623123456789012345')
    assert.equal(videoRow?.url, 'https://www.tiktok.com/@creator/video/7623123456789012345')
  })
})

test('metric refresh action returns visible errors before browser navigation when source, session, or session availability is invalid', async () => {
  await withTempDatabase(async () => {
    const missingSourceVideoId = 'video-missing-source'
    getDb()
      .prepare(`
        INSERT INTO videos (
          id, platform_video_id, url, first_seen_at, last_seen_at, last_access_state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        missingSourceVideoId,
        'missing-source',
        '',
        '2026-04-01T00:00:00.000Z',
        '2026-04-01T00:00:00.000Z',
        'active',
        '2026-04-01T00:00:00.000Z',
        '2026-04-01T00:00:00.000Z',
      )

    await expectRedirect(
      () =>
        refreshVideoMetricsAction(
          makeForm({
            videoId: missingSourceVideoId,
            returnTo: '/videos?aiFilter=all',
          }),
        ),
      '/videos?aiFilter=all&actionError=metric_refresh_missing_source_url',
    )

    const { recorded } = createTaskRunAndCandidate()
    await expectRedirect(
      () =>
        refreshVideoMetricsAction(
          makeForm({
            videoId: recorded.videoId,
            returnTo: '/videos?aiFilter=all',
          }),
        ),
      '/videos?aiFilter=all&actionError=metric_refresh_missing_session',
    )

    const session = createReadySession()
    const busyTaskId = createSourcingTask({
      sessionProfileId: session.id,
      presetId: null,
      keywordText: 'busy',
      approvedCountTarget: 20,
      collectedCountLimit: 50,
    })
    createCrawlSession({
      sourcingTaskId: busyTaskId,
      sessionProfileId: session.id,
      presetId: null,
      keywordText: 'busy',
      approvedCountTarget: 20,
      collectedCountLimit: 50,
      maxDurationSeconds: 25,
      sourceContext: 'keyword_player',
    })

    const snapshotsBefore = (getDb().prepare('SELECT COUNT(*) AS total FROM video_snapshots').get() as { total: number }).total
    await expectRedirect(
      () =>
        refreshVideoMetricsAction(
          makeForm({
            videoId: recorded.videoId,
            returnTo: '/videos?aiFilter=all',
          }),
        ),
      '/videos?aiFilter=all&actionError=metric_refresh_session_busy',
    )
    const snapshotsAfter = (getDb().prepare('SELECT COUNT(*) AS total FROM video_snapshots').get() as { total: number }).total
    assert.equal(snapshotsAfter, snapshotsBefore)
  })
})

test('metric refresh skips snapshot writes when no visible metrics were extracted', async () => {
  await withTempDatabase(async () => {
    const { sourcingTaskId, recorded } = createTaskRunAndCandidate()
    createReadySession()
    const beforeTask = getDb()
      .prepare('SELECT collected_count FROM sourcing_tasks WHERE id = ?')
      .get(sourcingTaskId) as { collected_count: number }
    const beforeCandidate = getCandidateWorkflowStateByCandidateId(recorded.candidateId)
    const snapshotsBefore = (getDb().prepare('SELECT COUNT(*) AS total FROM video_snapshots').get() as { total: number }).total
    let temporaryPageClosed = false

    await expectRedirect(
      () =>
        refreshVideoMetricsAction(
          makeForm({
            videoId: recorded.videoId,
            returnTo: '/videos?aiFilter=all',
          }),
          {
            launchSessionBrowser: async () => ({
              context: {
                newPage: async () => ({
                  goto: async () => null,
                  waitForTimeout: async () => null,
                  isClosed: () => temporaryPageClosed,
                  close: async () => {
                    temporaryPageClosed = true
                  },
                }),
              },
            }),
            extractTikTokVisibleMetrics: async () => ({
              url: 'https://www.tiktok.com/@creator/video/7623123456789012345',
              likeCount: null,
              commentCount: null,
              favoriteCount: null,
            }),
            metricExtractionTimeoutMs: 1,
          },
        ),
      '/videos?aiFilter=all&actionError=metric_refresh_no_metrics',
    )

    const snapshotsAfter = (getDb().prepare('SELECT COUNT(*) AS total FROM video_snapshots').get() as { total: number }).total
    const afterCandidate = getCandidateWorkflowStateByCandidateId(recorded.candidateId)
    const afterTask = getDb()
      .prepare('SELECT collected_count FROM sourcing_tasks WHERE id = ?')
      .get(sourcingTaskId) as { collected_count: number }

    assert.equal(snapshotsAfter, snapshotsBefore)
    assert.equal(temporaryPageClosed, true)
    assert.deepEqual(afterCandidate, beforeCandidate)
    assert.equal(afterTask.collected_count, beforeTask.collected_count)
  })
})
