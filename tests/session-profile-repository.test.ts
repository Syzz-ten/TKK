import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { getDb, resetDbForTests } from '../src/lib/db'
import { createSessionProfile, getTaskPresetById, listSessionProfiles } from '../src/lib/repository'

function withTempDatabase(fn: () => void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-session-profile-test-'))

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

test('createSessionProfile inserts a reusable browser session profile', () => {
  withTempDatabase(() => {
    const result = createSessionProfile({
      name: 'TikTok Chrome Login',
      platformUsername: '@Creator_Name',
      browserEngine: 'chrome',
      notes: 'Manual login profile',
    })

    assert.equal(result.reusedExisting, false)
    assert.equal(result.session?.name, 'TikTok Chrome Login')
    assert.equal(result.session?.platformUsername, 'creator_name')
    assert.equal(result.session?.browserEngine, 'chrome')
    assert.equal(result.session?.notes, 'Manual login profile')
    assert.equal(result.session?.isActive, false)
    assert.equal(result.session?.loginState, 'unknown')
    assert.equal(result.session?.loginStateDetail, null)
    assert.match(result.session?.profileDirName ?? '', /^tiktok-chrome-login-/)
    assert.match(result.session?.loginStateMessage ?? '', /@creator_name/)

    const sessions = listSessionProfiles()
    assert.equal(sessions.length, 1)
    assert.equal(sessions[0]?.id, result.session?.id)
  })
})

test('createSessionProfile reuses an existing profile for the same platform account', () => {
  withTempDatabase(() => {
    const first = createSessionProfile({
      name: 'Primary Login',
      platformUsername: '@Creator_Name',
      browserEngine: 'chrome',
      notes: '',
    })
    const second = createSessionProfile({
      name: 'Duplicate Login',
      platformUsername: 'creator_name',
      browserEngine: 'msedge',
      notes: 'Should not create another row',
    })

    assert.equal(first.reusedExisting, false)
    assert.equal(second.reusedExisting, true)
    assert.equal(second.session?.id, first.session?.id)
    assert.equal(second.session?.name, 'Primary Login')
    assert.equal(listSessionProfiles().length, 1)
  })
})

test('task preset frame timestamps tolerate invalid persisted JSON', () => {
  withTempDatabase(() => {
    const db = getDb()
    const createdAt = '2026-05-10T09:00:00.000Z'
    const insertPreset = db.prepare(`
      INSERT INTO task_presets (
        id,
        name,
        keyword_text,
        target_new_videos,
        hidden_in_ui,
        approved_count_target,
        collected_count_limit,
        max_duration_seconds,
        frame_timestamps_json,
        ai_provider_mode,
        capture_comments,
        comments_limit,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    insertPreset.run(
      'preset-bad-json',
      'Bad JSON',
      'pregnancy',
      100,
      0,
      20,
      100,
      25,
      '{bad-json',
      'off',
      1,
      3,
      createdAt,
      createdAt,
    )
    insertPreset.run(
      'preset-non-array',
      'Non-array JSON',
      'pregnancy',
      100,
      0,
      20,
      100,
      25,
      '{"seconds":[1,3,8]}',
      'off',
      1,
      3,
      createdAt,
      createdAt,
    )
    insertPreset.run(
      'preset-wrong-type',
      'Wrong item type',
      'pregnancy',
      100,
      0,
      20,
      100,
      25,
      '[1,"3",8]',
      'off',
      1,
      3,
      createdAt,
      createdAt,
    )
    insertPreset.run(
      'preset-normal',
      'Normal JSON',
      'pregnancy',
      100,
      0,
      20,
      100,
      25,
      '[2,5,9]',
      'off',
      1,
      3,
      createdAt,
      createdAt,
    )

    assert.deepEqual(getTaskPresetById('preset-bad-json')?.frameTimestamps, [1, 3, 8])
    assert.deepEqual(getTaskPresetById('preset-non-array')?.frameTimestamps, [1, 3, 8])
    assert.deepEqual(getTaskPresetById('preset-wrong-type')?.frameTimestamps, [1, 3, 8])
    assert.deepEqual(getTaskPresetById('preset-normal')?.frameTimestamps, [2, 5, 9])
  })
})
