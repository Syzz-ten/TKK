import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { getDb, resetDbForTests } from '../src/lib/db'
import {
  createAnalysisProfile,
  createCrawlSession,
  createSourcingTask,
  createTaskPreset,
  getAnalysisProfileById,
  getCrawlSessionById,
  getDefaultAnalysisProfile,
  getLatestAiAnalysisBySnapshotId,
  getSourcingTaskById,
  getTaskPresetById,
  hideAnalysisProfile,
  listAnalysisProfiles,
  listTaskPresets,
  resolveEffectiveAnalysisProfile,
  saveAiAnalysis,
  updateAnalysisProfile,
  updateTaskPreset,
} from '../src/lib/repository'

const CANONICAL_DEFAULT_PROFILE_ID = 'analysis-profile-default-real-footage'

function withTempDatabase(fn: () => void) {
  const previousCwd = process.cwd()
  const tempDirectory = mkdtempSync(join(tmpdir(), 'tkcclto-analysis-profile-test-'))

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

test('default analysis profile is seeded and cannot disappear from the visible list', () => {
  withTempDatabase(() => {
    const defaultProfile = getDefaultAnalysisProfile()

    assert.ok(defaultProfile)
    assert.equal(defaultProfile.id, CANONICAL_DEFAULT_PROFILE_ID)
    assert.equal(defaultProfile.isDefault, true)
    assert.match(defaultProfile.name, /默认真人素材判断|Default Real-Footage Review/)
    assert.ok(defaultProfile.promptInstructions.length > 0)
    assert.ok(defaultProfile.acceptanceNotes.length > 0)

    const visibleProfiles = listAnalysisProfiles()
    assert.ok(visibleProfiles.some((profile) => profile.id === defaultProfile.id))
  })
})

test('startup makes the canonical analysis profile the only default when legacy defaults exist', () => {
  withTempDatabase(() => {
    resetDbForTests()
    mkdirSync(join(process.cwd(), '.data'), { recursive: true })
    const legacyDb = new DatabaseSync(join(process.cwd(), '.data', 'tkcclto.sqlite'))
    legacyDb.exec(`
      CREATE TABLE IF NOT EXISTS analysis_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        prompt_instructions TEXT NOT NULL DEFAULT '',
        json_schema_hint TEXT NOT NULL DEFAULT '',
        acceptance_notes TEXT NOT NULL DEFAULT '',
        is_default INTEGER NOT NULL DEFAULT 0,
        hidden_in_ui INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
    legacyDb.prepare(`
      INSERT INTO analysis_profiles (
        id,
        name,
        description,
        prompt_instructions,
        json_schema_hint,
        acceptance_notes,
        is_default,
        hidden_in_ui,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'legacy-custom-default',
      'Legacy custom default',
      'Legacy description.',
      'Legacy prompt.',
      '{"legacy":true}',
      'Legacy notes.',
      1,
      0,
      '2026-05-13T08:00:00.000Z',
      '2099-01-01T00:00:00.000Z',
    )
    legacyDb.close()
    resetDbForTests()

    const db = getDb()
    const canonical = db
      .prepare('SELECT id, is_default FROM analysis_profiles WHERE id = ? LIMIT 1')
      .get(CANONICAL_DEFAULT_PROFILE_ID) as { id: string; is_default: number } | undefined
    const legacy = db
      .prepare('SELECT id, is_default FROM analysis_profiles WHERE id = ? LIMIT 1')
      .get('legacy-custom-default') as { id: string; is_default: number } | undefined

    assert.equal(canonical?.id, CANONICAL_DEFAULT_PROFILE_ID)
    assert.equal(canonical?.is_default, 1)
    assert.equal(legacy?.is_default, 0)
    assert.equal(getDefaultAnalysisProfile().id, CANONICAL_DEFAULT_PROFILE_ID)
    assert.equal(resolveEffectiveAnalysisProfile(null).snapshot.id, CANONICAL_DEFAULT_PROFILE_ID)
  })
})

test('analysis profiles can be created, updated, and hidden while the default profile remains protected', () => {
  withTempDatabase(() => {
    const created = createAnalysisProfile({
      name: 'Strict OCR-first profile',
      description: 'Favor OCR and caption evidence.',
      promptInstructions: 'Use OCR text first.',
      jsonSchemaHint: '{"notes":"guidance only"}',
      acceptanceNotes: 'Do not infer sensitive states from appearance.',
    })

    assert.ok(created)
    assert.equal(created.name, 'Strict OCR-first profile')
    assert.equal(created.hiddenInUi, false)

    const updated = updateAnalysisProfile({
      analysisProfileId: created.id,
      name: 'Strict OCR-first profile v2',
      description: 'Updated description.',
      promptInstructions: '',
      jsonSchemaHint: '',
      acceptanceNotes: 'Updated acceptance notes.',
    })

    assert.equal(updated?.name, 'Strict OCR-first profile v2')
    assert.equal(updated?.promptInstructions, '')
    assert.equal(updated?.jsonSchemaHint, '')

    hideAnalysisProfile(created.id)
    assert.equal(getAnalysisProfileById(created.id)?.hiddenInUi, true)

    const defaultProfile = getDefaultAnalysisProfile()
    assert.throws(() => hideAnalysisProfile(defaultProfile.id), /default analysis profile/i)
  })
})

test('legacy null profile ids fall back to the default profile snapshot for presets, tasks, and runs', () => {
  withTempDatabase(() => {
    const db = getDb()
    const defaultProfile = getDefaultAnalysisProfile()
    const createdAt = '2026-05-13T08:00:00.000Z'

    db.prepare(`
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
        analysis_profile_id,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'preset-legacy-profile-null',
      'Legacy preset',
      'pregnancy',
      100,
      0,
      20,
      100,
      25,
      '[1,3,8]',
      'local',
      1,
      3,
      null,
      createdAt,
      createdAt,
    )

    const preset = getTaskPresetById('preset-legacy-profile-null')
    assert.equal(preset?.analysisProfileId, defaultProfile.id)

    const resolved = resolveEffectiveAnalysisProfile(null)
    assert.equal(resolved.profile.id, defaultProfile.id)
    assert.equal(JSON.parse(resolved.snapshotJson).id, defaultProfile.id)
  })
})

test('task and run snapshots preserve the selected analysis profile content', () => {
  withTempDatabase(() => {
    const profile = createAnalysisProfile({
      name: 'Keyword cross-check profile',
      description: 'Custom description.',
      promptInstructions: 'Demand direct text evidence before matched terms.',
      jsonSchemaHint: '{"matchedTerms":"array"}',
      acceptanceNotes: 'Keywords are not evidence.',
    })
    assert.ok(profile)

    createTaskPreset({
      name: 'Profile preset',
      keywordText: 'pregnancy vlog',
      approvedCountTarget: 20,
      collectedCountLimit: 100,
      maxDurationSeconds: 25,
      frameTimestamps: [1, 3, 8],
      aiProviderMode: 'local',
      captureComments: true,
      commentsLimit: 3,
      analysisProfileId: profile.id,
    })

    const preset = listAnalysisProfiles()
    assert.ok(preset.some((item) => item.id === profile.id))

    const resolved = resolveEffectiveAnalysisProfile(profile.id)
    const sourcingTaskId = createSourcingTask({
      sessionProfileId: null,
      presetId: null,
      keywordText: 'pregnancy vlog',
      approvedCountTarget: 20,
      collectedCountLimit: 100,
      analysisProfileId: resolved.profile.id,
      analysisProfileName: resolved.profile.name,
      analysisProfileSnapshotJson: resolved.snapshotJson,
    })
    const crawlSessionId = createCrawlSession({
      sourcingTaskId,
      sessionProfileId: null,
      presetId: null,
      keywordText: 'pregnancy vlog',
      approvedCountTarget: 20,
      collectedCountLimit: 100,
      maxDurationSeconds: 25,
      analysisProfileId: resolved.profile.id,
      analysisProfileName: resolved.profile.name,
      analysisProfileSnapshotJson: resolved.snapshotJson,
    })

    const task = getSourcingTaskById(sourcingTaskId)
    const run = getCrawlSessionById(crawlSessionId)
    assert.ok(task)
    assert.ok(run)
    const taskSnapshot = JSON.parse(task?.analysisProfileSnapshotJson ?? '{}')
    const runSnapshot = JSON.parse(run?.analysisProfileSnapshotJson ?? '{}')

    assert.equal(task?.analysisProfileId, profile.id)
    assert.equal(task?.analysisProfileName, profile.name)
    assert.equal(taskSnapshot.promptInstructions, 'Demand direct text evidence before matched terms.')
    assert.equal(run?.analysisProfileId, profile.id)
    assert.equal(run?.analysisProfileName, profile.name)
    assert.equal(runSnapshot.jsonSchemaHint, '{"matchedTerms":"array"}')
  })
})

test('continuation-style runs keep the frozen task profile snapshot after preset edits', () => {
  withTempDatabase(() => {
    const profileA = createAnalysisProfile({
      name: 'Profile A',
      description: 'Original profile.',
      promptInstructions: 'Use profile A rules.',
      jsonSchemaHint: '{"profile":"A"}',
      acceptanceNotes: 'A notes.',
    })
    const profileB = createAnalysisProfile({
      name: 'Profile B',
      description: 'Updated preset profile.',
      promptInstructions: 'Use profile B rules.',
      jsonSchemaHint: '{"profile":"B"}',
      acceptanceNotes: 'B notes.',
    })
    assert.ok(profileA)
    assert.ok(profileB)

    createTaskPreset({
      name: 'Profile-bound preset',
      keywordText: 'pregnancy vlog',
      approvedCountTarget: 20,
      collectedCountLimit: 100,
      maxDurationSeconds: 25,
      frameTimestamps: [1, 3, 8],
      aiProviderMode: 'local',
      captureComments: true,
      commentsLimit: 3,
      analysisProfileId: profileA.id,
    })
    const preset = listTaskPresets().find((item) => item.name === 'Profile-bound preset')
    assert.ok(preset)

    const frozen = resolveEffectiveAnalysisProfile(profileA.id)
    const sourcingTaskId = createSourcingTask({
      sessionProfileId: null,
      presetId: preset.id,
      keywordText: 'pregnancy vlog',
      approvedCountTarget: 20,
      collectedCountLimit: 100,
      analysisProfileId: frozen.snapshot.id,
      analysisProfileName: frozen.snapshot.name,
      analysisProfileSnapshotJson: frozen.snapshotJson,
    })

    updateTaskPreset({
      presetId: preset.id,
      name: preset.name,
      keywordText: preset.keywordText,
      approvedCountTarget: preset.approvedCountTarget,
      collectedCountLimit: preset.collectedCountLimit,
      maxDurationSeconds: preset.maxDurationSeconds,
      frameTimestamps: preset.frameTimestamps,
      aiProviderMode: preset.aiProviderMode,
      captureComments: preset.captureComments,
      commentsLimit: preset.commentsLimit,
      analysisProfileId: profileB.id,
    })

    const task = getSourcingTaskById(sourcingTaskId)
    assert.ok(task)
    const continuationProfile = resolveEffectiveAnalysisProfile(task.analysisProfileId, task.analysisProfileSnapshotJson)
    const crawlSessionId = createCrawlSession({
      sourcingTaskId,
      sessionProfileId: null,
      presetId: preset.id,
      keywordText: task.keywordText,
      approvedCountTarget: task.approvedCountTarget,
      collectedCountLimit: task.collectedCountLimit,
      maxDurationSeconds: 25,
      analysisProfileId: continuationProfile.snapshot.id,
      analysisProfileName: continuationProfile.snapshot.name,
      analysisProfileSnapshotJson: continuationProfile.snapshotJson,
    })

    const run = getCrawlSessionById(crawlSessionId)
    const runSnapshot = JSON.parse(run?.analysisProfileSnapshotJson ?? '{}')
    assert.equal(run?.analysisProfileId, profileA.id)
    assert.equal(run?.analysisProfileName, profileA.name)
    assert.equal(runSnapshot.promptInstructions, 'Use profile A rules.')
    assert.notEqual(run?.analysisProfileId, profileB.id)
  })
})

test('ai analysis profile snapshot survives repository save and readback', () => {
  withTempDatabase(() => {
    const profile = createAnalysisProfile({
      name: 'AI persistence profile',
      description: 'Persist this profile.',
      promptInstructions: 'Use persisted profile rules.',
      jsonSchemaHint: '{"profile":"persisted"}',
      acceptanceNotes: 'Persisted notes.',
    })
    assert.ok(profile)
    const resolved = resolveEffectiveAnalysisProfile(profile.id)
    const db = getDb()
    const now = '2026-05-13T08:00:00.000Z'
    db.prepare(`
      INSERT INTO videos (
        id,
        platform_video_id,
        url,
        author_account_id,
        author_handle,
        caption,
        duration_seconds,
        publish_timestamp,
        first_seen_at,
        last_seen_at,
        last_access_state,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'video-analysis-profile',
      'platform-analysis-profile',
      'https://www.tiktok.com/@demo/video/platform-analysis-profile',
      null,
      'demo',
      'pregnancy update',
      12,
      null,
      now,
      now,
      'available',
      now,
      now,
    )
    db.prepare(`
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
    `).run(
      'snapshot-analysis-profile',
      'video-analysis-profile',
      null,
      now,
      null,
      null,
      null,
      null,
      null,
      'available',
      null,
      'https://www.tiktok.com/@demo/video/platform-analysis-profile',
    )

    saveAiAnalysis({
      videoId: 'video-analysis-profile',
      snapshotId: 'snapshot-analysis-profile',
      providerMode: 'local',
      providerLabel: 'local-test',
      analysisStatus: 'completed',
      analysisProfileId: resolved.snapshot.id,
      analysisProfileName: resolved.snapshot.name,
      analysisProfileSnapshotJson: resolved.snapshotJson,
      isRealPerson: true,
      isRealisticStyle: true,
      sceneSummary: 'single person indoors',
      visibleActions: ['talking to camera'],
      containsProduct: false,
      containsBaby: false,
      containsTextOverlay: true,
      isAiGenerated: false,
      matchedTerms: ['pregnancy'],
      evidenceSources: ['caption'],
      rawResultJson: '{"ok":true}',
      failureReason: null,
    })

    const analysis = getLatestAiAnalysisBySnapshotId('snapshot-analysis-profile')
    assert.ok(analysis)
    assert.equal(analysis.analysisProfileId, profile.id)
    assert.equal(analysis.analysisProfileName, profile.name)
    assert.deepEqual(JSON.parse(analysis.analysisProfileSnapshotJson ?? '{}'), JSON.parse(resolved.snapshotJson))
  })
})
