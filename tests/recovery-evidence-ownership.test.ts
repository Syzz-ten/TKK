import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { getDb, resetDbForTests } from '../src/lib/db'
import { repairRecoveryRunEvidenceOwnership } from '../src/lib/repository'

function withTempDatabase(fn: () => void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-recovery-test-'))

  try {
    process.chdir(tempDirectory)
    resetDbForTests()
    fn()
  } finally {
    resetDbForTests()
    process.chdir(previousCwd)
    rmSync(tempDirectory, { recursive: true, force: true })
  }
}

function seedBaseRecords(db: ReturnType<typeof getDb>) {
  db.prepare(
    `
      INSERT INTO session_profiles (
        id,
        name,
        browser_engine,
        profile_dir_name,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `,
  ).run('session-1', 'Recovery Session', 'chrome', 'recovery-session', '2026-04-01T00:00:00.000Z', '2026-04-01T00:00:00.000Z')

  db.prepare(
    `
      INSERT INTO sourcing_tasks (
        id,
        session_profile_id,
        name,
        keyword_text,
        approved_count_target,
        collected_count_limit,
        status,
        progress_note,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    'task-1',
    'session-1',
    'Recovery Task',
    'pregnancy',
    20,
    100,
    'active',
    'Recovery task seeded for tests.',
    '2026-04-01T00:00:00.000Z',
    '2026-04-01T00:00:00.000Z',
  )

  db.prepare(
    `
      INSERT INTO crawl_sessions (
        id,
        sourcing_task_id,
        session_profile_id,
        keyword_text,
        target_new_videos,
        approved_count_target,
        collected_count_limit,
        max_duration_seconds,
        status,
        source_context,
        created_at,
        started_at,
        progress_note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    'run-old',
    'task-1',
    'session-1',
    'pregnancy',
    100,
    20,
    100,
    25,
    'completed',
    'keyword_player',
    '2026-04-01T00:00:00.000Z',
    '2026-04-01T00:00:00.000Z',
    'Old collection run.',
  )

  db.prepare(
    `
      INSERT INTO crawl_sessions (
        id,
        sourcing_task_id,
        session_profile_id,
        keyword_text,
        target_new_videos,
        approved_count_target,
        collected_count_limit,
        max_duration_seconds,
        status,
        source_context,
        created_at,
        started_at,
        progress_note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    'run-recovery',
    'task-1',
    'session-1',
    'pregnancy',
    100,
    20,
    100,
    25,
    'running',
    'keyword_player',
    '2026-04-02T00:00:00.000Z',
    '2026-04-02T00:00:00.000Z',
    'Recovery run.',
  )
}

test('repairRecoveryRunEvidenceOwnership rebinds recovery evidence to run-owned snapshots', () => {
  withTempDatabase(() => {
    const db = getDb()
    seedBaseRecords(db)

    db.prepare(
      `
        INSERT INTO videos (
          id,
          platform_video_id,
          url,
          author_handle,
          caption,
          first_seen_at,
          last_seen_at,
          last_access_state,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'video-1',
      'platform-video-1',
      'https://www.tiktok.com/@demo/video/1',
      'demo',
      'Demo caption',
      '2026-04-01T00:00:00.000Z',
      '2026-04-02T00:00:00.000Z',
      'active',
      '2026-04-01T00:00:00.000Z',
      '2026-04-02T00:00:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO videos (
          id,
          platform_video_id,
          url,
          author_handle,
          caption,
          first_seen_at,
          last_seen_at,
          last_access_state,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'video-2',
      'platform-video-2',
      'https://www.tiktok.com/@demo/video/2',
      'demo',
      'Second demo caption',
      '2026-04-01T00:00:00.000Z',
      '2026-04-02T00:00:00.000Z',
      'active',
      '2026-04-01T00:00:00.000Z',
      '2026-04-02T00:00:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO video_snapshots (
          id,
          video_id,
          crawl_session_id,
          snapshot_timestamp,
          view_count,
          like_count,
          comment_count,
          favorite_count,
          share_count,
          access_state,
          status_reason,
          url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'snapshot-old',
      'video-1',
      'run-old',
      '2026-04-01T00:10:00.000Z',
      100,
      10,
      2,
      1,
      0,
      'active',
      null,
      'https://www.tiktok.com/@demo/video/1',
    )

    db.prepare(
      `
        INSERT INTO video_snapshots (
          id,
          video_id,
          crawl_session_id,
          snapshot_timestamp,
          view_count,
          like_count,
          comment_count,
          favorite_count,
          share_count,
          access_state,
          status_reason,
          url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'snapshot-old-2',
      'video-2',
      'run-old',
      '2026-04-01T00:12:00.000Z',
      120,
      12,
      3,
      1,
      0,
      'active',
      null,
      'https://www.tiktok.com/@demo/video/2',
    )

    db.prepare(
      `
        INSERT INTO task_candidates (
          id,
          sourcing_task_id,
          video_id,
          latest_crawl_session_id,
          last_snapshot_id,
          workflow_state,
          state_reason,
          last_seen_at,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'candidate-existing',
      'task-1',
      'video-1',
      'run-recovery',
      'snapshot-old',
      'ready_for_review',
      'Recovered candidate.',
      '2026-04-02T00:10:00.000Z',
      '2026-04-01T00:05:00.000Z',
      '2026-04-02T00:10:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO task_candidates (
          id,
          sourcing_task_id,
          video_id,
          latest_crawl_session_id,
          last_snapshot_id,
          workflow_state,
          state_reason,
          last_seen_at,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'candidate-created-during-recovery',
      'task-1',
      'video-2',
      'run-recovery',
      'snapshot-old-2',
      'queued',
      'Should stay untouched because it was created during recovery.',
      '2026-04-02T00:20:00.000Z',
      '2026-04-02T00:15:00.000Z',
      '2026-04-02T00:20:00.000Z',
    )

    const insertFrameCapture = db.prepare(
      `
        INSERT INTO frame_captures (
          id,
          video_id,
          snapshot_id,
          capture_scope,
          frame_index,
          requested_second,
          image_path,
          capture_status,
          overlay_text,
          capture_method,
          capture_failure_reason,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    )

    insertFrameCapture.run(
      'frame-old',
      'video-1',
      'snapshot-old',
      'video_frame',
      0,
      1,
      'old.png',
      'success',
      'old overlay',
      'test',
      null,
      '2026-04-01T00:30:00.000Z',
    )

    for (let index = 0; index < 4; index += 1) {
      insertFrameCapture.run(
        `frame-recovery-${index}`,
        'video-1',
        'snapshot-old',
        index === 3 ? 'page_context' : 'video_frame',
        index,
        index + 1,
        `recovery-${index}.png`,
        'success',
        'recovery overlay',
        'test',
        null,
        `2026-04-02T00:2${index}:00.000Z`,
      )
    }

    db.prepare(
      `
        INSERT INTO ai_analyses (
          id,
          video_id,
          snapshot_id,
          provider_mode,
          provider_label,
          analysis_status,
          visible_actions_json,
          matched_terms_json,
          evidence_sources_json,
          raw_result_json,
          failure_reason,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'analysis-old',
      'video-1',
      'snapshot-old',
      'local',
      'Local Model',
      'completed',
      '[]',
      '[]',
      '[]',
      '{}',
      null,
      '2026-04-01T00:35:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO ai_analyses (
          id,
          video_id,
          snapshot_id,
          provider_mode,
          provider_label,
          analysis_status,
          visible_actions_json,
          matched_terms_json,
          evidence_sources_json,
          raw_result_json,
          failure_reason,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'analysis-recovery',
      'video-1',
      'snapshot-old',
      'local',
      'Local Model',
      'completed',
      '[]',
      '[]',
      '[]',
      '{}',
      null,
      '2026-04-02T00:25:00.000Z',
    )

    const result = repairRecoveryRunEvidenceOwnership({
      sourcingTaskId: 'task-1',
      crawlSessionId: 'run-recovery',
    })

    assert.equal(result.repairedCandidateCount, 1)
    assert.equal(result.repairedCandidates[0]?.candidateId, 'candidate-existing')
    assert.equal(result.repairedCandidates[0]?.movedFrameCaptures, 4)
    assert.equal(result.repairedCandidates[0]?.movedAiAnalyses, 1)

    const taskCandidateCount = db
      .prepare('SELECT COUNT(*) AS total FROM task_candidates')
      .get() as { total: number }
    assert.equal(Number(taskCandidateCount.total), 2)

    const recoverySnapshotRows = db
      .prepare(
        `
          SELECT id
          FROM video_snapshots
          WHERE crawl_session_id = 'run-recovery'
          ORDER BY snapshot_timestamp ASC
        `,
      )
      .all() as Array<{ id: string }>

    assert.equal(recoverySnapshotRows.length, 1)
    const recoverySnapshotId = recoverySnapshotRows[0]?.id
    assert.ok(recoverySnapshotId)

    const repairedCandidate = db
      .prepare(
        `
          SELECT last_snapshot_id
          FROM task_candidates
          WHERE id = 'candidate-existing'
        `,
      )
      .get() as { last_snapshot_id: string }
    assert.equal(repairedCandidate.last_snapshot_id, recoverySnapshotId)

    const untouchedCandidate = db
      .prepare(
        `
          SELECT last_snapshot_id
          FROM task_candidates
          WHERE id = 'candidate-created-during-recovery'
        `,
      )
      .get() as { last_snapshot_id: string }
    assert.equal(untouchedCandidate.last_snapshot_id, 'snapshot-old-2')

    const recoveryFrameCount = db
      .prepare(
        `
          SELECT COUNT(*) AS total
          FROM frame_captures
          WHERE snapshot_id = ?
        `,
      )
      .get(recoverySnapshotId) as { total: number }
    assert.equal(Number(recoveryFrameCount.total), 4)

    const oldFrameCount = db
      .prepare(
        `
          SELECT COUNT(*) AS total
          FROM frame_captures
          WHERE snapshot_id = 'snapshot-old'
        `,
      )
      .get() as { total: number }
    assert.equal(Number(oldFrameCount.total), 1)

    const recoveryAnalysisCount = db
      .prepare(
        `
          SELECT COUNT(*) AS total
          FROM ai_analyses
          WHERE snapshot_id = ?
        `,
      )
      .get(recoverySnapshotId) as { total: number }
    assert.equal(Number(recoveryAnalysisCount.total), 1)

    const oldAnalysisCount = db
      .prepare(
        `
          SELECT COUNT(*) AS total
          FROM ai_analyses
          WHERE snapshot_id = 'snapshot-old'
        `,
      )
      .get() as { total: number }
    assert.equal(Number(oldAnalysisCount.total), 1)

    const strictAuditCounts = db
      .prepare(
        `
          SELECT
            (
              SELECT COUNT(*)
              FROM video_snapshots
              WHERE crawl_session_id = 'run-recovery'
            ) AS video_snapshots_total,
            (
              SELECT COUNT(*)
              FROM frame_captures fc
              INNER JOIN video_snapshots vs ON vs.id = fc.snapshot_id
              WHERE vs.crawl_session_id = 'run-recovery'
            ) AS frame_captures_total,
            (
              SELECT COUNT(*)
              FROM ai_analyses aa
              INNER JOIN video_snapshots vs ON vs.id = aa.snapshot_id
              WHERE vs.crawl_session_id = 'run-recovery'
            ) AS ai_analyses_total
        `,
      )
      .get() as {
      video_snapshots_total: number
      frame_captures_total: number
      ai_analyses_total: number
    }

    assert.equal(Number(strictAuditCounts.video_snapshots_total), 1)
    assert.equal(Number(strictAuditCounts.frame_captures_total), 4)
    assert.equal(Number(strictAuditCounts.ai_analyses_total), 1)
  })
})

test('repairRecoveryRunEvidenceOwnership is a no-op when recovery evidence already belongs to the recovery run', () => {
  withTempDatabase(() => {
    const db = getDb()
    seedBaseRecords(db)

    db.prepare(
      `
        INSERT INTO videos (
          id,
          platform_video_id,
          url,
          author_handle,
          caption,
          first_seen_at,
          last_seen_at,
          last_access_state,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'video-2',
      'platform-video-2',
      'https://www.tiktok.com/@demo/video/2',
      'demo',
      'Demo caption 2',
      '2026-04-01T00:00:00.000Z',
      '2026-04-02T00:00:00.000Z',
      'active',
      '2026-04-01T00:00:00.000Z',
      '2026-04-02T00:00:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO video_snapshots (
          id,
          video_id,
          crawl_session_id,
          snapshot_timestamp,
          access_state,
          url
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'snapshot-recovery-owned',
      'video-2',
      'run-recovery',
      '2026-04-02T00:10:00.000Z',
      'active',
      'https://www.tiktok.com/@demo/video/2',
    )

    db.prepare(
      `
        INSERT INTO task_candidates (
          id,
          sourcing_task_id,
          video_id,
          latest_crawl_session_id,
          last_snapshot_id,
          workflow_state,
          state_reason,
          last_seen_at,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'candidate-already-owned',
      'task-1',
      'video-2',
      'run-recovery',
      'snapshot-recovery-owned',
      'ready_for_review',
      'Already repaired.',
      '2026-04-02T00:10:00.000Z',
      '2026-04-01T00:05:00.000Z',
      '2026-04-02T00:10:00.000Z',
    )

    const result = repairRecoveryRunEvidenceOwnership({
      sourcingTaskId: 'task-1',
      crawlSessionId: 'run-recovery',
    })

    assert.equal(result.repairedCandidateCount, 0)

    const recoverySnapshotCount = db
      .prepare(
        `
          SELECT COUNT(*) AS total
          FROM video_snapshots
          WHERE crawl_session_id = 'run-recovery'
        `,
      )
      .get() as { total: number }
    assert.equal(Number(recoverySnapshotCount.total), 1)
  })
})
