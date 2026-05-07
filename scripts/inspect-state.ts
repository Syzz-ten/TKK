import {
  createCrawlSession,
  getCrawlSessionById,
  repairRecoveryRunEvidenceOwnership,
  getSourcingTaskById,
  getTaskPresetById,
  listCrawlSessionEvents,
  listQueuedCandidatesForSourcingTask,
} from '../src/lib/repository'
import { spawnDetachedTsx } from '../src/lib/process'
import { getDb } from '../src/lib/db'
import { auditPerVideoEventSequence, getPerVideoAuditKey } from '../src/lib/crawl/per-video-event-audit'

type CommandName =
  | 'start-backlog-recovery'
  | 'run-summary'
  | 'task-summary'
  | 'wait-run'
  | 'recovery-audit'
  | 'repair-recovery-evidence'
  | 'per-video-audit'

type ParsedCommand = {
  command: CommandName
  positionals: string[]
  flags: Record<string, string>
}

function parseCommand(): ParsedCommand {
  const [command, ...rest] = process.argv.slice(2)
  if (!command) {
    throw new Error('Missing inspect-state command.')
  }

  const positionals: string[] = []
  const flags: Record<string, string> = {}

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]
    if (token.startsWith('--')) {
      const key = token.slice(2)
      const next = rest[index + 1]
      if (!next || next.startsWith('--')) {
        throw new Error(`Missing value for flag --${key}.`)
      }
      flags[key] = next
      index += 1
      continue
    }

    positionals.push(token)
  }

  return {
    command: command as CommandName,
    positionals,
    flags,
  }
}

function requireFlag(flags: Record<string, string>, name: string): string {
  const value = flags[name]
  if (!value) {
    throw new Error(`Missing required flag --${name}.`)
  }

  return value
}

function summarizeTaskCandidateStates(sourcingTaskId: string) {
  const db = getDb()
  const rows = db
    .prepare(
      `
        SELECT workflow_state, COUNT(*) AS total
        FROM task_candidates
        WHERE sourcing_task_id = ?
        GROUP BY workflow_state
      `,
    )
    .all(sourcingTaskId) as Array<{ workflow_state: string; total: number }>

  return rows.reduce<Record<string, number>>((accumulator, row) => {
    accumulator[row.workflow_state] = Number(row.total)
    return accumulator
  }, {})
}

function summarizeRunEvents(crawlSessionId: string) {
  const db = getDb()
  const eventCounts = db
    .prepare(
      `
        SELECT event_type, COUNT(*) AS total
        FROM crawl_session_events
        WHERE crawl_session_id = ?
        GROUP BY event_type
      `,
    )
    .all(crawlSessionId) as Array<{ event_type: string; total: number }>

  const recentEvents = db
    .prepare(
      `
        SELECT event_type, message, created_at
        FROM crawl_session_events
        WHERE crawl_session_id = ?
        ORDER BY created_at ASC
      `,
    )
    .all(crawlSessionId) as Array<{ event_type: string; message: string; created_at: string }>

  return {
    eventCounts: eventCounts.reduce<Record<string, number>>((accumulator, row) => {
      accumulator[row.event_type] = Number(row.total)
      return accumulator
    }, {}),
    recentEvents,
  }
}

const phaseOneEvidenceEventTypes = new Set([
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
  'ai_provider_unavailable',
  'ai_analysis_timeout',
  'ai_response_invalid',
  'evidence_gate_blocked',
])

function buildPerVideoAudit(crawlSessionId: string) {
  const crawlSession = getCrawlSessionById(crawlSessionId)
  if (!crawlSession) {
    throw new Error(`Crawl session ${crawlSessionId} was not found.`)
  }

  const events = listCrawlSessionEvents(crawlSessionId, 5000).slice().reverse()
  const phaseOneEvents = events.filter((event) => phaseOneEvidenceEventTypes.has(event.eventType))
  const auditableEvents = phaseOneEvents.filter((event) => getPerVideoAuditKey(event) !== null)
  const unauditablePhaseOneEvents = phaseOneEvents.filter((event) => getPerVideoAuditKey(event) === null)
  const auditRecords = auditPerVideoEventSequence(events)

  return {
    crawlSession: {
      id: crawlSession.id,
      status: crawlSession.status,
      sourcingTaskId: crawlSession.sourcingTaskId,
      keywordText: crawlSession.keywordText,
      progressNote: crawlSession.progressNote,
      lastErrorText: crawlSession.lastErrorText,
    },
    totals: {
      eventCount: events.length,
      phaseOneEvidenceEventCount: phaseOneEvents.length,
      auditableEventCount: auditableEvents.length,
      auditableRecords: auditRecords.length,
      passedRecords: auditRecords.filter(
        (record) => record.countsTowardAcceptance && record.hasAdvanceAfterEvidenceClosure,
      ).length,
      failedRecords: auditRecords.filter(
        (record) => record.countsTowardAcceptance && !record.hasAdvanceAfterEvidenceClosure,
      ).length,
      supersededRetryRecords: auditRecords.filter((record) => record.supersededByLaterAdvance).length,
      unauditablePhaseOneEventCount: unauditablePhaseOneEvents.length,
    },
    records: auditRecords,
    unauditablePhaseOneEvents: unauditablePhaseOneEvents.map((event) => ({
      id: event.id,
      eventType: event.eventType,
      message: event.message,
      createdAt: event.createdAt,
      eventDataJson: event.eventDataJson,
    })),
  }
}

function printJson(value: unknown) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

function parseDeclaredQueuedBacklogCount(recentEvents: Array<{ event_type: string; message: string; created_at: string }>) {
  const backlogEvent = recentEvents.find((event) => event.event_type === 'queued_backlog_detected')
  if (!backlogEvent) {
    return null
  }

  const match = backlogEvent.message.match(/Found (\d+) queued candidates/i)
  if (!match) {
    return null
  }

  return Number.parseInt(match[1] ?? '0', 10)
}

async function startBacklogRecovery(sourcingTaskId: string) {
  const sourcingTask = getSourcingTaskById(sourcingTaskId)
  if (!sourcingTask || !sourcingTask.sessionProfileId) {
    throw new Error(`Sourcing task ${sourcingTaskId} is missing or has no session profile.`)
  }

  const preset = sourcingTask.presetId ? getTaskPresetById(sourcingTask.presetId) : null
  const crawlSessionId = createCrawlSession({
    sourcingTaskId: sourcingTask.id,
    sessionProfileId: sourcingTask.sessionProfileId,
    presetId: sourcingTask.presetId,
    keywordText: sourcingTask.keywordText,
    approvedCountTarget: sourcingTask.approvedCountTarget,
    collectedCountLimit: sourcingTask.collectedCountLimit,
    maxDurationSeconds: preset?.maxDurationSeconds ?? 25,
    sourceContext: 'keyword_player',
  })

  spawnDetachedTsx('scripts/crawl-runner.ts', [crawlSessionId])

  printJson({
    command: 'start-backlog-recovery',
    sourcingTaskId,
    crawlSessionId,
    queuedBeforeStart: listQueuedCandidatesForSourcingTask(sourcingTaskId, 500).length,
  })
}

function buildRunSummary(crawlSessionId: string) {
  const crawlSession = getCrawlSessionById(crawlSessionId)
  if (!crawlSession) {
    throw new Error(`Crawl session ${crawlSessionId} was not found.`)
  }

  const sourcingTask = crawlSession.sourcingTaskId ? getSourcingTaskById(crawlSession.sourcingTaskId) : null
  return {
    crawlSession,
    sourcingTask,
    candidateStates: sourcingTask ? summarizeTaskCandidateStates(sourcingTask.id) : {},
    ...summarizeRunEvents(crawlSessionId),
  }
}

function getPreexistingCandidatesTouchedByRun(sourcingTaskId: string, crawlSessionId: string, crawlSessionCreatedAt: string) {
  const db = getDb()
  return db
    .prepare(
      `
        SELECT
          tc.id,
          tc.video_id,
          videos.platform_video_id,
          tc.workflow_state,
          tc.created_at,
          tc.latest_crawl_session_id,
          tc.last_snapshot_id
        FROM task_candidates tc
        INNER JOIN videos ON videos.id = tc.video_id
        LEFT JOIN video_snapshots vs
          ON vs.id = tc.last_snapshot_id
        WHERE tc.sourcing_task_id = ?
          AND tc.created_at < ?
          AND (
            tc.latest_crawl_session_id = ?
            OR vs.crawl_session_id = ?
          )
        ORDER BY tc.created_at ASC
      `,
    )
    .all(sourcingTaskId, crawlSessionCreatedAt, crawlSessionId, crawlSessionId) as Array<{
      id: string
      video_id: string
      platform_video_id: string | null
      workflow_state: string
      created_at: string
      latest_crawl_session_id: string | null
      last_snapshot_id: string | null
    }>
}

function getTaskCandidatesTouchedByRun(sourcingTaskId: string, crawlSessionId: string) {
  const db = getDb()
  return db
    .prepare(
      `
        SELECT
          tc.id,
          tc.video_id,
          videos.platform_video_id,
          tc.workflow_state,
          tc.created_at,
          tc.latest_crawl_session_id,
          tc.last_snapshot_id
        FROM task_candidates tc
        INNER JOIN videos ON videos.id = tc.video_id
        LEFT JOIN video_snapshots vs
          ON vs.id = tc.last_snapshot_id
        WHERE tc.sourcing_task_id = ?
          AND (
            tc.latest_crawl_session_id = ?
            OR vs.crawl_session_id = ?
          )
        ORDER BY tc.created_at ASC
      `,
    )
    .all(sourcingTaskId, crawlSessionId, crawlSessionId) as Array<{
      id: string
      video_id: string
      platform_video_id: string | null
      workflow_state: string
      created_at: string
      latest_crawl_session_id: string | null
      last_snapshot_id: string | null
    }>
}

function getRecoveryRunSnapshotStats(crawlSessionId: string) {
  const db = getDb()
  const videoSnapshotsRow = db
    .prepare(
      `
        SELECT COUNT(*) AS total
        FROM video_snapshots
        WHERE crawl_session_id = ?
      `,
    )
    .get(crawlSessionId) as { total: number | bigint }

  const frameCapturesRow = db
    .prepare(
      `
        SELECT COUNT(*) AS total
        FROM frame_captures fc
        INNER JOIN video_snapshots vs ON vs.id = fc.snapshot_id
        WHERE vs.crawl_session_id = ?
      `,
    )
    .get(crawlSessionId) as { total: number | bigint }

  const aiAnalysesRow = db
    .prepare(
      `
        SELECT COUNT(*) AS total
        FROM ai_analyses aa
        INNER JOIN video_snapshots vs ON vs.id = aa.snapshot_id
        WHERE vs.crawl_session_id = ?
      `,
    )
    .get(crawlSessionId) as { total: number | bigint }

  return {
    videoSnapshots: Number(videoSnapshotsRow.total ?? 0),
    frameCaptures: Number(frameCapturesRow.total ?? 0),
    aiAnalyses: Number(aiAnalysesRow.total ?? 0),
  }
}

function getRecoveryRunSnapshotIds(crawlSessionId: string) {
  const db = getDb()
  const rows = db
    .prepare(
      `
        SELECT id
        FROM video_snapshots
        WHERE crawl_session_id = ?
      `,
    )
    .all(crawlSessionId) as Array<{ id: string }>

  return new Set(rows.map((row) => row.id))
}

function buildRecoveryAudit(taskId: string, runId: string) {
  const crawlSession = getCrawlSessionById(runId)
  if (!crawlSession) {
    throw new Error(`Crawl session ${runId} was not found.`)
  }

  const sourcingTask = getSourcingTaskById(taskId)
  if (!sourcingTask) {
    throw new Error(`Sourcing task ${taskId} was not found.`)
  }

  const candidateStates = summarizeTaskCandidateStates(taskId)
  const runEvents = summarizeRunEvents(runId)
  const recoverySnapshotStats = getRecoveryRunSnapshotStats(runId)
  const originalQueuedCandidates = getPreexistingCandidatesTouchedByRun(taskId, runId, crawlSession.createdAt)
  const touchedCandidates = getTaskCandidatesTouchedByRun(taskId, runId)
  const recoveryRunSnapshotIds = getRecoveryRunSnapshotIds(runId)
  const declaredQueuedBacklogCount = parseDeclaredQueuedBacklogCount(runEvents.recentEvents)

  const createdDuringRecovery = touchedCandidates.filter((candidate) => candidate.created_at >= crawlSession.createdAt)

  return {
    recoveryRun: {
      id: crawlSession.id,
      status: crawlSession.status,
      sourceContext: crawlSession.sourceContext,
      createdAt: crawlSession.createdAt,
      seenTotalCount: crawlSession.seenTotalCount,
      discoveredUniqueCount: crawlSession.discoveredUniqueCount,
      collectedCount: crawlSession.collectedCount,
      eventCounts: runEvents.eventCounts,
      producedQueuedCandidateEvents: Number(runEvents.eventCounts.queued_candidate ?? 0),
      producedAdvancedVideoEvents: Number(runEvents.eventCounts.advanced_video ?? 0),
      videoSnapshots: recoverySnapshotStats.videoSnapshots,
      frameCaptures: recoverySnapshotStats.frameCaptures,
      aiAnalyses: recoverySnapshotStats.aiAnalyses,
      backlogOnlySemantics: {
        declaredQueuedBacklogCount,
        seenTotalCountIsZero: crawlSession.seenTotalCount === 0,
        discoveredUniqueCountIsZero: crawlSession.discoveredUniqueCount === 0,
        collectedCountIsZero: crawlSession.collectedCount === 0,
        noQueuedCandidateEvents: Number(runEvents.eventCounts.queued_candidate ?? 0) === 0,
        noAdvancedVideoEvents: Number(runEvents.eventCounts.advanced_video ?? 0) === 0,
        noNewCandidatesCreatedDuringRecoveryRun: createdDuringRecovery.length === 0,
      },
    },
    sourcingTask: {
      id: sourcingTask.id,
      status: sourcingTask.status,
      candidateStates,
      queuedCount: listQueuedCandidatesForSourcingTask(taskId, 500).length,
    },
    backlogProof: {
      originalQueuedCount: declaredQueuedBacklogCount ?? originalQueuedCandidates.length,
      originalQueuedFinalStates: originalQueuedCandidates.map((candidate) => ({
        id: candidate.id,
        videoId: candidate.video_id,
        platformVideoId: candidate.platform_video_id,
        workflowState: candidate.workflow_state,
        latestCrawlSessionId: candidate.latest_crawl_session_id,
        lastSnapshotId: candidate.last_snapshot_id,
        createdAt: candidate.created_at,
        latestRunMatchesRecovery: candidate.latest_crawl_session_id === runId,
        lastSnapshotOwnedByRecovery:
          candidate.last_snapshot_id !== null && recoveryRunSnapshotIds.has(candidate.last_snapshot_id),
      })),
      touchedExistingQueuedCount: originalQueuedCandidates.length,
      newCandidatesCreatedDuringRecoveryRun: createdDuringRecovery.map((candidate) => ({
        id: candidate.id,
        videoId: candidate.video_id,
        platformVideoId: candidate.platform_video_id,
        workflowState: candidate.workflow_state,
        createdAt: candidate.created_at,
      })),
    },
  }
}

async function waitForRun(crawlSessionId: string, timeoutMs: number) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    const crawlSession = getCrawlSessionById(crawlSessionId)
    if (!crawlSession) {
      throw new Error(`Crawl session ${crawlSessionId} was not found while waiting.`)
    }

    if (crawlSession.status === 'completed' || crawlSession.status === 'failed' || crawlSession.status === 'paused') {
      printJson({
        command: 'wait-run',
        completed: true,
        elapsedMs: Date.now() - startedAt,
        ...buildRunSummary(crawlSessionId),
      })
      return
    }

    await new Promise((resolve) => setTimeout(resolve, 3000))
  }

  printJson({
    command: 'wait-run',
    completed: false,
    elapsedMs: timeoutMs,
    ...buildRunSummary(crawlSessionId),
  })
}

async function main() {
  const { command, positionals, flags } = parseCommand()

  if (command === 'start-backlog-recovery') {
    const sourcingTaskId = flags['task-id'] ?? positionals[0]
    if (!sourcingTaskId) {
      throw new Error('Missing sourcingTaskId for start-backlog-recovery.')
    }
    await startBacklogRecovery(sourcingTaskId)
    return
  }

  if (command === 'run-summary') {
    const crawlSessionId = flags['run-id'] ?? positionals[0]
    if (!crawlSessionId) {
      throw new Error('Missing crawlSessionId for run-summary.')
    }
    printJson(buildRunSummary(crawlSessionId))
    return
  }

  if (command === 'task-summary') {
    const sourcingTaskId = flags['task-id'] ?? positionals[0]
    if (!sourcingTaskId) {
      throw new Error('Missing sourcingTaskId for task-summary.')
    }
    const sourcingTask = getSourcingTaskById(sourcingTaskId)
    printJson({
      sourcingTask,
      candidateStates: summarizeTaskCandidateStates(sourcingTaskId),
      queuedCount: listQueuedCandidatesForSourcingTask(sourcingTaskId, 500).length,
    })
    return
  }

  if (command === 'wait-run') {
    const crawlSessionId = flags['run-id'] ?? positionals[0]
    const timeoutMs = Number.parseInt(flags['timeout-ms'] ?? positionals[1] ?? '180000', 10)
    if (!crawlSessionId) {
      throw new Error('Missing crawlSessionId for wait-run.')
    }
    await waitForRun(crawlSessionId, timeoutMs)
    return
  }

  if (command === 'recovery-audit') {
    const taskId = requireFlag(flags, 'task-id')
    const runId = requireFlag(flags, 'run-id')
    printJson(buildRecoveryAudit(taskId, runId))
    return
  }

  if (command === 'per-video-audit') {
    const crawlSessionId = flags['run-id'] ?? positionals[0]
    if (!crawlSessionId) {
      throw new Error('Missing crawlSessionId for per-video-audit.')
    }
    printJson(buildPerVideoAudit(crawlSessionId))
    return
  }

  if (command === 'repair-recovery-evidence') {
    const taskId = requireFlag(flags, 'task-id')
    const runId = requireFlag(flags, 'run-id')
    printJson(repairRecoveryRunEvidenceOwnership({ sourcingTaskId: taskId, crawlSessionId: runId }))
    return
  }

  throw new Error(`Unsupported inspect-state command: ${command}`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
