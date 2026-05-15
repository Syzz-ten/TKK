import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  isCompletedDuplicateWorkflowState,
  planDuplicateVideoEncounter,
} from '../src/lib/crawl/continuation-deduplication'
import { getDb, resetDbForTests } from '../src/lib/db'
import {
  createCrawlSession,
  createRunOwnedEvidenceSnapshotForCandidate,
  createSourcingTask,
  findTaskCandidateForSourcingTaskPlatformVideo,
  listEvidenceBacklogCandidatesForSourcingTask,
  recordVideoEncounter,
  updateTaskCandidateWorkflowState,
} from '../src/lib/repository'
import type { CandidateWorkflowState } from '../src/lib/types'

function withTestDb(fn: () => void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-continuation-dedup-test-'))

  process.chdir(tempDirectory)
  resetDbForTests()
  try {
    fn()
  } finally {
    resetDbForTests()
    process.chdir(previousCwd)
    rmSync(tempDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
}

function createTaskAndRun() {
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

  return { sourcingTaskId, crawlSessionId }
}

function recordCandidate(input: {
  crawlSessionId: string
  platformVideoId: string
}) {
  return recordVideoEncounter({
    crawlSessionId: input.crawlSessionId,
    keyword: 'moms',
    sourceType: 'keyword_player',
    platformVideoId: input.platformVideoId,
    url: `https://www.tiktok.com/@creator/video/${input.platformVideoId}`,
    authorHandle: 'creator',
    authorAccountId: null,
    caption: 'caption',
    durationSeconds: 12,
    publishTimestamp: null,
    viewCount: 1,
    likeCount: 1,
    commentCount: 0,
    favoriteCount: 0,
    shareCount: 0,
    accessState: 'active',
    statusReason: null,
  })
}

function countRows(tableName: string) {
  const row = getDb().prepare(`SELECT COUNT(*) AS total FROM ${tableName}`).get() as {
    total: number
  }
  return Number(row.total)
}

test('repository lookup finds an existing same-task candidate by platform video id', () => {
  withTestDb(() => {
    const { sourcingTaskId, crawlSessionId } = createTaskAndRun()
    const recorded = recordCandidate({ crawlSessionId, platformVideoId: 'video-ready' })
    updateTaskCandidateWorkflowState({
      candidateId: recorded.candidateId,
      workflowState: 'ready_for_review',
      stateReason: 'Ready.',
    })

    const lookup = findTaskCandidateForSourcingTaskPlatformVideo({
      sourcingTaskId,
      platformVideoId: 'video-ready',
    })

    assert.equal(lookup?.belongsToSourcingTask, true)
    assert.equal(lookup?.candidateId, recorded.candidateId)
    assert.equal(lookup?.videoId, recorded.videoId)
    assert.equal(lookup?.platformVideoId, 'video-ready')
    assert.equal(lookup?.workflowState, 'ready_for_review')
  })
})

test('completed candidate states are planned as duplicate skips with no snapshot, OCR, or AI work', () => {
  const states: CandidateWorkflowState[] = [
    'ready_for_review',
    'approved',
    'rejected',
    'triaged_out',
  ]

  for (const workflowState of states) {
    assert.equal(isCompletedDuplicateWorkflowState(workflowState), true)
    const decision = planDuplicateVideoEncounter({
      candidateId: `candidate-${workflowState}`,
      videoId: `video-${workflowState}`,
      platformVideoId: `platform-${workflowState}`,
      workflowState,
      stateReason: null,
      latestCrawlSessionId: 'run-1',
      lastSnapshotId: 'snapshot-1',
      belongsToSourcingTask: true,
    })

    assert.equal(decision.action, 'skip_existing')
    assert.equal(decision.eventType, 'duplicate_video_skipped')
    assert.equal(decision.shouldCreateSnapshot, false)
    assert.equal(decision.shouldRunOcr, false)
    assert.equal(decision.shouldRunAi, false)
  }
})

test('retry-needed duplicate candidates are planned for recovery-owned evidence', () => {
  withTestDb(() => {
    const { sourcingTaskId, crawlSessionId } = createTaskAndRun()
    const recorded = recordCandidate({ crawlSessionId, platformVideoId: 'video-retry' })
    updateTaskCandidateWorkflowState({
      candidateId: recorded.candidateId,
      workflowState: 'retry_needed',
      stateReason: 'Needs retry.',
    })

    const beforeSnapshots = countRows('video_snapshots')
    const lookup = findTaskCandidateForSourcingTaskPlatformVideo({
      sourcingTaskId,
      platformVideoId: 'video-retry',
    })
    const decision = planDuplicateVideoEncounter(lookup)

    assert.equal(decision.action, 'retry_existing')
    assert.equal(decision.eventType, 'duplicate_video_retrying')
    assert.equal(decision.shouldCreateSnapshot, true)
    assert.equal(decision.shouldRunOcr, true)
    assert.equal(decision.shouldRunAi, true)

    const recoverySnapshot = createRunOwnedEvidenceSnapshotForCandidate({
      candidateId: recorded.candidateId,
      crawlSessionId,
      url: 'https://www.tiktok.com/@creator/video/video-retry',
      accessState: 'active',
      statusReason: 'Recovery evidence.',
      viewCount: 2,
      likeCount: 1,
      commentCount: 0,
      favoriteCount: 0,
      shareCount: 0,
    })

    assert.equal(countRows('video_snapshots'), beforeSnapshots + 1)
    assert.notEqual(recoverySnapshot.snapshotId, recorded.snapshotId)
  })
})

test('evidence backlog listing prioritizes retry-needed before queued candidates', () => {
  withTestDb(() => {
    const { sourcingTaskId, crawlSessionId } = createTaskAndRun()
    const queued = recordCandidate({ crawlSessionId, platformVideoId: 'video-queued' })
    const retry = recordCandidate({ crawlSessionId, platformVideoId: 'video-retry-first' })
    updateTaskCandidateWorkflowState({
      candidateId: retry.candidateId,
      workflowState: 'retry_needed',
      stateReason: 'Retry before new collection.',
    })

    const backlog = listEvidenceBacklogCandidatesForSourcingTask(sourcingTaskId, 10)

    assert.equal(backlog.length, 2)
    assert.equal(backlog[0]?.candidate.id, retry.candidateId)
    assert.equal(backlog[0]?.candidate.workflowState, 'retry_needed')
    assert.equal(backlog[1]?.candidate.id, queued.candidateId)
    assert.equal(backlog[1]?.candidate.workflowState, 'queued')
  })
})

test('crawl runner checks duplicate state before writing snapshot or evidence', () => {
  const source = readFileSync(join(process.cwd(), 'scripts', 'crawl-runner.ts'), 'utf8')
  const lookupIndex = source.indexOf('findTaskCandidateForSourcingTaskPlatformVideo')
  const recordIndex = source.indexOf('recordVideoEncounter({')
  const skipStart = source.indexOf("duplicateDecision.action === 'skip_existing'")
  const retryStart = source.indexOf("duplicateDecision.action === 'retry_existing'")
  const skipBranch = source.slice(skipStart, retryStart)

  assert.ok(lookupIndex >= 0)
  assert.ok(recordIndex >= 0)
  assert.ok(lookupIndex < recordIndex)
  assert.match(skipBranch, /duplicate_video_skipped/)
  assert.match(skipBranch, /advanceToNextTikTokVideo/)
  assert.match(skipBranch, /continue/)
  assert.equal(skipBranch.includes('recordVideoEncounter({'), false)
  assert.equal(skipBranch.includes('processPerVideoEvidence({'), false)
})

test('crawl runner detects retry-needed and queued backlog before entering new collection loop', () => {
  const source = readFileSync(join(process.cwd(), 'scripts', 'crawl-runner.ts'), 'utf8')
  const backlogIndex = source.indexOf(
    'listEvidenceBacklogCandidatesForSourcingTask(crawlSession.sourcingTaskId, 500)',
  )
  const loopIndex = source.indexOf('while (!page.isClosed())')
  const eventIndex = source.indexOf('queued_backlog_detected')

  assert.ok(backlogIndex >= 0)
  assert.ok(loopIndex >= 0)
  assert.ok(eventIndex >= 0)
  assert.ok(backlogIndex < loopIndex)
  assert.ok(eventIndex < loopIndex)
})
