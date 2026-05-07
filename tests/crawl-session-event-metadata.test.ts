import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { getDb, resetDbForTests } from '../src/lib/db'
import { appendCrawlSessionEvent, listCrawlSessionEvents, listCrawlSessionRecentEventsChronological } from '../src/lib/repository'

function withTempDatabase(fn: () => void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-event-metadata-test-'))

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

function seedRun() {
  const db = getDb()
  db.prepare(
    `
      INSERT INTO crawl_sessions (
        id,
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
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    'run-1',
    'pregnancy',
    5,
    3,
    5,
    25,
    'running',
    'keyword_player',
    '2026-04-24T09:00:00.000Z',
    '2026-04-24T09:00:00.000Z',
    'Event metadata compatibility test.',
  )
}

test('crawl session events tolerate null, invalid, and valid event_data_json', () => {
  withTempDatabase(() => {
    const db = getDb()
    seedRun()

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
      'old-event',
      'run-1',
      'queued_candidate',
      'Old event without metadata.',
      null,
      '2026-04-24T09:01:00.000Z',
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
      'invalid-event',
      'run-1',
      'analysis_completed',
      'Invalid metadata should not break parsing.',
      '{invalid-json',
      '2026-04-24T09:02:00.000Z',
    )

    appendCrawlSessionEvent('run-1', 'advanced_video', 'Advanced after evidence closure.', {
      platformVideoId: 'video-1',
      candidateId: 'candidate-1',
      snapshotId: 'snapshot-1',
      workflowState: 'ready_for_review',
      sourcePhase: 'live_loop',
      ocrStatus: 'completed',
      analysisStatus: 'completed',
    })

    const events = listCrawlSessionEvents('run-1', 10)
    const oldEvent = events.find((event) => event.id === 'old-event')
    const invalidEvent = events.find((event) => event.id === 'invalid-event')
    const newEvent = events.find((event) => event.eventType === 'advanced_video')

    assert.equal(oldEvent?.eventData, null)
    assert.equal(oldEvent?.eventDataJson, null)
    assert.equal(invalidEvent?.eventData, null)
    assert.equal(invalidEvent?.eventDataJson, '{invalid-json')
    assert.equal(newEvent?.eventData?.platformVideoId, 'video-1')
    assert.equal(newEvent?.eventData?.candidateId, 'candidate-1')

    const chronological = listCrawlSessionRecentEventsChronological('run-1', 10)
    assert.equal(chronological[0]?.id, 'old-event')
    assert.equal(chronological[1]?.id, 'invalid-event')
    assert.equal(chronological.at(-1)?.eventType, 'advanced_video')
  })
})
