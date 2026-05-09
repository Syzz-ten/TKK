import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { getDb, resetDbForTests } from '../src/lib/db'
import { buildFrameCaptureImageUrl } from '../src/lib/frame-capture-url'
import { getFocusedRunEvidenceSelection, getLatestAiAnalysisBySnapshotId } from '../src/lib/repository'

function withTempDatabase(fn: (tempDirectory: string) => void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-workbench-evidence-'))

  try {
    process.chdir(tempDirectory)
    resetDbForTests()
    fn(tempDirectory)
  } finally {
    resetDbForTests()
    process.chdir(previousCwd)
    rmSync(tempDirectory, { recursive: true, force: true })
  }
}

function seedBaseRun(db: ReturnType<typeof getDb>) {
  db.prepare(
    `
      INSERT INTO sourcing_tasks (
        id,
        name,
        keyword_text,
        approved_count_target,
        collected_count_limit,
        status,
        progress_note,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    'task-1',
    'Workbench task',
    'pregnancy',
    20,
    100,
    'active',
    'Active task.',
    '2026-05-06T09:00:00.000Z',
    '2026-05-06T09:00:00.000Z',
  )

  db.prepare(
    `
      INSERT INTO crawl_sessions (
        id,
        sourcing_task_id,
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
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    'run-1',
    'task-1',
    'pregnancy',
    100,
    20,
    100,
    25,
    'running',
    'keyword_player',
    '2026-05-06T09:00:00.000Z',
    '2026-05-06T09:00:00.000Z',
    'Evidence selection test run.',
  )

  db.prepare(
    `
      INSERT INTO videos (
        id,
        platform_video_id,
        url,
        first_seen_at,
        last_seen_at,
        last_access_state,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    'video-1',
    'platform-video-1',
    'https://example.com/video-1',
    '2026-05-06T09:01:00.000Z',
    '2026-05-06T09:05:00.000Z',
    'active',
    '2026-05-06T09:01:00.000Z',
    '2026-05-06T09:05:00.000Z',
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
      'candidate-1',
      'task-1',
      'video-1',
      'run-1',
      null,
      'ready_for_review',
      'Evidence is complete.',
    '2026-05-06T09:05:00.000Z',
    '2026-05-06T09:01:00.000Z',
    '2026-05-06T09:05:00.000Z',
  )
}

test('getFocusedRunEvidenceSelection walks backward within the focused run to the latest auditable event', () => {
  withTempDatabase(() => {
    const db = getDb()
    seedBaseRun(db)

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
      'snapshot-1',
      'video-1',
      'run-1',
      '2026-05-06T09:02:00.000Z',
      'active',
      'https://example.com/video-1?s=1',
    )

    db.prepare(
      `
        INSERT INTO crawl_session_events (
          id,
          crawl_session_id,
          event_type,
          message,
          event_data_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'event-auditable',
      'run-1',
      'analysis_completed',
      'Earlier event has valid metadata.',
      JSON.stringify({
        platformVideoId: 'platform-video-1',
        candidateId: 'candidate-1',
        snapshotId: 'snapshot-1',
        workflowState: 'ready_for_review',
        sourcePhase: 'live_loop',
        ocrStatus: 'completed',
        analysisStatus: 'completed',
      }),
      '2026-05-06T09:05:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO crawl_session_events (
          id,
          crawl_session_id,
          event_type,
          message,
          event_data_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'event-terminal',
      'run-1',
      'collection_stopped',
      'Latest event is terminal and non-auditable.',
      '{invalid-json',
      '2026-05-06T09:06:00.000Z',
    )

    const selection = getFocusedRunEvidenceSelection('run-1')

    assert.equal(selection.status, 'ready')
    assert.equal(selection.anchor?.eventType, 'analysis_completed')
    assert.equal(selection.anchor?.createdAt, '2026-05-06T09:05:00.000Z')
    assert.equal(selection.anchor?.platformVideoId, 'platform-video-1')
    assert.equal(selection.anchor?.candidateId, 'candidate-1')
    assert.equal(selection.anchor?.snapshotId, 'snapshot-1')
    assert.equal(selection.selectionReason, 'Selected latest auditable event within the focused run.')
  })
})

test('getFocusedRunEvidenceSelection returns empty state when the focused run has no auditable events anywhere', () => {
  withTempDatabase(() => {
    const db = getDb()
    seedBaseRun(db)

    db.prepare(
      `
        INSERT INTO crawl_session_events (
          id,
          crawl_session_id,
          event_type,
          message,
          event_data_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'event-1',
      'run-1',
      'analysis_completed',
      'Latest event has invalid metadata.',
      '{invalid-json',
      '2026-05-06T09:06:00.000Z',
    )

    const selection = getFocusedRunEvidenceSelection('run-1')

    assert.equal(selection.status, 'no_data')
    assert.equal(selection.anchor, null)
    assert.match(selection.selectionReason, /No auditable .* focused run/)
  })
})

test('getFocusedRunEvidenceSelection never crosses into another run or a global latest video fallback', () => {
  withTempDatabase(() => {
    const db = getDb()
    seedBaseRun(db)

    db.prepare(
      `
        INSERT INTO sourcing_tasks (
          id,
          name,
          keyword_text,
          approved_count_target,
          collected_count_limit,
          status,
          progress_note,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'task-2',
      'Other task',
      'other',
      20,
      100,
      'active',
      'Other active task.',
      '2026-05-06T09:00:00.000Z',
      '2026-05-06T09:00:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO crawl_sessions (
          id,
          sourcing_task_id,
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
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'run-2',
      'task-2',
      'other',
      100,
      20,
      100,
      25,
      'completed',
      'keyword_player',
      '2026-05-06T09:10:00.000Z',
      '2026-05-06T09:10:00.000Z',
      'Other run with auditable evidence.',
    )

    db.prepare(
      `
        INSERT INTO videos (
          id,
          platform_video_id,
          url,
          first_seen_at,
          last_seen_at,
          last_access_state,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'video-2',
      'platform-video-2',
      'https://example.com/video-2',
      '2026-05-06T09:10:00.000Z',
      '2026-05-06T09:10:00.000Z',
      'active',
      '2026-05-06T09:10:00.000Z',
      '2026-05-06T09:10:00.000Z',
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
      'candidate-2',
      'task-2',
      'video-2',
      'run-2',
      null,
      'ready_for_review',
      'Other run evidence.',
      '2026-05-06T09:10:00.000Z',
      '2026-05-06T09:10:00.000Z',
      '2026-05-06T09:10:00.000Z',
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
      'snapshot-2',
      'video-2',
      'run-2',
      '2026-05-06T09:10:00.000Z',
      'active',
      'https://example.com/video-2?s=1',
    )

    db.prepare(
      `
        INSERT INTO crawl_session_events (
          id,
          crawl_session_id,
          event_type,
          message,
          event_data_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'run-1-terminal',
      'run-1',
      'collection_stopped',
      'Focused run has only terminal non-auditable event.',
      null,
      '2026-05-06T09:06:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO crawl_session_events (
          id,
          crawl_session_id,
          event_type,
          message,
          event_data_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'run-2-auditable',
      'run-2',
      'analysis_completed',
      'Other run has auditable metadata.',
      JSON.stringify({
        platformVideoId: 'platform-video-2',
        candidateId: 'candidate-2',
        snapshotId: 'snapshot-2',
        workflowState: 'ready_for_review',
        sourcePhase: 'live_loop',
        ocrStatus: 'completed',
        analysisStatus: 'completed',
      }),
      '2026-05-06T09:11:00.000Z',
    )

    const selection = getFocusedRunEvidenceSelection('run-1')

    assert.equal(selection.status, 'no_data')
    assert.equal(selection.anchor, null)
    assert.match(selection.selectionReason, /No auditable .* focused run/)
  })
})

test('getFocusedRunEvidenceSelection chooses the latest effective snapshot and flags missing images', () => {
  withTempDatabase((tempDirectory) => {
    const db = getDb()
    seedBaseRun(db)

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
      'snapshot-1',
      'video-1',
      'run-1',
      '2026-05-06T09:02:00.000Z',
      'active',
      'https://example.com/video-1?s=1',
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
      'snapshot-2',
      'video-1',
      'run-1',
      '2026-05-06T09:04:00.000Z',
      'active',
      'https://example.com/video-1?s=2',
    )

    const existingImagePath = join(
      tempDirectory,
      '.data',
      'frame-captures',
      'video-1',
      'snapshot-2',
      'frame-01.png',
    )
    mkdirSync(join(tempDirectory, '.data', 'frame-captures', 'video-1', 'snapshot-2'), { recursive: true })
    writeFileSync(existingImagePath, 'test')

    db.prepare(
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
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'frame-1',
      'video-1',
      'snapshot-2',
      'video_frame',
      0,
      1,
      existingImagePath,
      'success',
      'frame text',
      '2026-05-06T09:04:30.000Z',
    )

    db.prepare(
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
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'frame-page-missing',
      'video-1',
      'snapshot-2',
      'page_context',
      0,
      0,
      join(tempDirectory, '.data', 'frame-captures', 'video-1', 'snapshot-2', 'missing-page.png'),
      'success',
      'page text',
      '2026-05-06T09:04:40.000Z',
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
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'analysis-2',
      'video-1',
      'snapshot-2',
      'local',
      'Local provider',
      'completed',
      '[]',
      '["pregnancy"]',
      '["overlay_text"]',
      '{"decision":"ready_for_review"}',
      '2026-05-06T09:04:45.000Z',
    )

    db.prepare(
      `
        INSERT INTO crawl_session_events (
          id,
          crawl_session_id,
          event_type,
          message,
          event_data_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'retry-1',
      'run-1',
      'advance_failed',
      'Older retry failed.',
      JSON.stringify({
        platformVideoId: 'platform-video-1',
        candidateId: 'candidate-1',
        snapshotId: 'snapshot-1',
        workflowState: 'ready_for_review',
        sourcePhase: 'live_loop',
        ocrStatus: 'completed',
        analysisStatus: 'completed',
      }),
      '2026-05-06T09:03:00.000Z',
    )

    db.prepare(
      `
        INSERT INTO crawl_session_events (
          id,
          crawl_session_id,
          event_type,
          message,
          event_data_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `,
    ).run(
      'retry-2',
      'run-1',
      'advanced_video',
      'Latest effective snapshot advanced.',
      JSON.stringify({
        platformVideoId: 'platform-video-1',
        candidateId: 'candidate-1',
        snapshotId: 'snapshot-2',
        workflowState: 'ready_for_review',
        sourcePhase: 'live_loop',
        ocrStatus: 'completed',
        analysisStatus: 'completed',
      }),
      '2026-05-06T09:05:00.000Z',
    )

    const selection = getFocusedRunEvidenceSelection('run-1')

    assert.equal(selection.anchor?.snapshotId, 'snapshot-2')
    assert.equal(selection.anchor?.candidateId, 'candidate-1')
    assert.equal(selection.status, 'image_missing')
    assert.equal(selection.frameCaptures.length, 1)
    assert.equal(selection.aiAnalysis?.analysisStatus, 'completed')
  })
})

test('AI analysis JSON array fields tolerate invalid persisted JSON', () => {
  withTempDatabase(() => {
    const db = getDb()
    seedBaseRun(db)
    const createdAt = '2026-05-06T09:04:45.000Z'
    const insertSnapshot = db.prepare(`
      INSERT INTO video_snapshots (
        id,
        video_id,
        crawl_session_id,
        snapshot_timestamp,
        access_state,
        url
      ) VALUES (?, ?, ?, ?, ?, ?)
    `)
    insertSnapshot.run(
      'snapshot-invalid',
      'video-1',
      'run-1',
      '2026-05-06T09:04:00.000Z',
      'active',
      'https://example.com/video-1?s=invalid',
    )
    insertSnapshot.run(
      'snapshot-normal',
      'video-1',
      'run-1',
      '2026-05-06T09:04:30.000Z',
      'active',
      'https://example.com/video-1?s=normal',
    )
    const insertAnalysis = db.prepare(`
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
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    insertAnalysis.run(
      'analysis-invalid',
      'video-1',
      'snapshot-invalid',
      'local',
      'Local provider',
      'completed',
      '{bad-json',
      '{"terms":["pregnancy"]}',
      '["overlay_text",42]',
      createdAt,
    )
    insertAnalysis.run(
      'analysis-normal',
      'video-1',
      'snapshot-normal',
      'cloud',
      'Cloud provider',
      'completed',
      '["talking to camera"]',
      '["pregnancy"]',
      '["caption","overlay_text"]',
      createdAt,
    )

    const invalidAnalysis = getLatestAiAnalysisBySnapshotId('snapshot-invalid')
    assert.deepEqual(invalidAnalysis?.visibleActions, [])
    assert.deepEqual(invalidAnalysis?.matchedTerms, [])
    assert.deepEqual(invalidAnalysis?.evidenceSources, [])

    const normalAnalysis = getLatestAiAnalysisBySnapshotId('snapshot-normal')
    assert.deepEqual(normalAnalysis?.visibleActions, ['talking to camera'])
    assert.deepEqual(normalAnalysis?.matchedTerms, ['pregnancy'])
    assert.deepEqual(normalAnalysis?.evidenceSources, ['caption', 'overlay_text'])
  })
})

test('buildFrameCaptureImageUrl always routes image paths through the API', () => {
  const imageUrl = buildFrameCaptureImageUrl('.data/frame-captures/video-1/snapshot-2/frame 01.png')
  assert.equal(
    imageUrl,
    '/api/frame-captures?path=.data%2Fframe-captures%2Fvideo-1%2Fsnapshot-2%2Fframe%2001.png',
  )
})
