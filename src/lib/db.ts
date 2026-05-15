import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

let database: DatabaseSync | null = null

export const DEFAULT_ANALYSIS_PROFILE_ID = 'analysis-profile-default-real-footage'
const DEFAULT_ANALYSIS_PROFILE_NAME = '默认真人素材判断 / Default Real-Footage Review'
const DEFAULT_ANALYSIS_PROFILE_DESCRIPTION =
  '保守判断，不从外貌推断敏感状态。优先 caption、OCR、画面内文字和直接可见证据。keyword 只是任务意图，不是证据本身。输出固定 JSON 字段。'
const DEFAULT_ANALYSIS_PROFILE_PROMPT_INSTRUCTIONS =
  'Use conservative evidence standards. Do not infer sensitive personal states from body shape or appearance alone. Prioritize caption text, OCR text, on-screen text, and directly visible scene evidence. Treat keyword context as operator intent only, not as evidence.'
const DEFAULT_ANALYSIS_PROFILE_JSON_SCHEMA_HINT =
  '{"requiredKeys":["isRealPerson","isRealisticStyle","sceneSummary","visibleActions","containsProduct","containsBaby","containsTextOverlay","isAiGenerated","matchedTerms","evidenceSources"]}'
const DEFAULT_ANALYSIS_PROFILE_ACCEPTANCE_NOTES =
  'Return the fixed JSON keys only. Keep matchedTerms grounded in direct evidence. Use null or [] when evidence is weak, mixed, or missing.'

function ensureColumn(db: DatabaseSync, tableName: string, columnName: string, columnSql: string) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>
  const hasColumn = columns.some((column) => column.name === columnName)

  if (!hasColumn) {
    try {
      db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnSql}`)
    } catch (error) {
      if (error instanceof Error && /duplicate column name/i.test(error.message)) {
        return
      }
      throw error
    }
  }
}

function createSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS session_profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      platform_username TEXT,
      browser_engine TEXT NOT NULL,
      profile_dir_name TEXT NOT NULL UNIQUE,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      hidden_in_ui INTEGER NOT NULL DEFAULT 0,
      login_state TEXT NOT NULL DEFAULT 'unknown',
      login_state_detail TEXT,
      login_state_message TEXT,
      login_state_checked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      keyword_text TEXT NOT NULL,
      target_new_videos INTEGER NOT NULL,
      hidden_in_ui INTEGER NOT NULL DEFAULT 0,
      approved_count_target INTEGER NOT NULL DEFAULT 20,
      collected_count_limit INTEGER NOT NULL DEFAULT 100,
      max_duration_seconds INTEGER NOT NULL,
      frame_timestamps_json TEXT NOT NULL,
      ai_provider_mode TEXT NOT NULL,
      capture_comments INTEGER NOT NULL DEFAULT 1,
      comments_limit INTEGER NOT NULL DEFAULT 3,
      analysis_profile_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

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

    CREATE TABLE IF NOT EXISTS monitored_accounts (
      id TEXT PRIMARY KEY,
      handle TEXT NOT NULL UNIQUE,
      display_name TEXT,
      monitoring_status TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS runtime_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sourcing_tasks (
      id TEXT PRIMARY KEY,
      session_profile_id TEXT,
      preset_id TEXT,
      analysis_profile_id TEXT,
      analysis_profile_name TEXT,
      analysis_profile_snapshot_json TEXT,
      name TEXT NOT NULL,
      keyword_text TEXT NOT NULL,
      approved_count_target INTEGER NOT NULL,
      collected_count_limit INTEGER NOT NULL,
      collected_count INTEGER NOT NULL DEFAULT 0,
      queued_count INTEGER NOT NULL DEFAULT 0,
      triaged_out_count INTEGER NOT NULL DEFAULT 0,
      enriching_count INTEGER NOT NULL DEFAULT 0,
      ready_for_review_count INTEGER NOT NULL DEFAULT 0,
      approved_count INTEGER NOT NULL DEFAULT 0,
      rejected_count INTEGER NOT NULL DEFAULT 0,
      retry_needed_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      hidden_in_ui INTEGER NOT NULL DEFAULT 0,
      progress_note TEXT,
      started_at TEXT,
      finished_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (session_profile_id) REFERENCES session_profiles(id),
      FOREIGN KEY (preset_id) REFERENCES task_presets(id)
    );

    CREATE TABLE IF NOT EXISTS crawl_sessions (
      id TEXT PRIMARY KEY,
      sourcing_task_id TEXT,
      session_profile_id TEXT,
      preset_id TEXT,
      analysis_profile_id TEXT,
      analysis_profile_name TEXT,
      analysis_profile_snapshot_json TEXT,
      keyword_text TEXT NOT NULL,
      target_new_videos INTEGER NOT NULL,
      approved_count_target INTEGER NOT NULL DEFAULT 20,
      collected_count_limit INTEGER NOT NULL DEFAULT 100,
      collected_count INTEGER NOT NULL DEFAULT 0,
      max_duration_seconds INTEGER NOT NULL,
      discovered_unique_count INTEGER NOT NULL DEFAULT 0,
      approved_count INTEGER NOT NULL DEFAULT 0,
      seen_total_count INTEGER NOT NULL DEFAULT 0,
      duplicates_count INTEGER NOT NULL DEFAULT 0,
      skipped_duration_count INTEGER NOT NULL DEFAULT 0,
      inaccessible_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft',
      hidden_in_ui INTEGER NOT NULL DEFAULT 0,
      source_context TEXT NOT NULL DEFAULT 'keyword_player',
      started_at TEXT,
      finished_at TEXT,
      created_at TEXT NOT NULL,
      progress_note TEXT,
      last_error_text TEXT,
      FOREIGN KEY (sourcing_task_id) REFERENCES sourcing_tasks(id),
      FOREIGN KEY (session_profile_id) REFERENCES session_profiles(id),
      FOREIGN KEY (preset_id) REFERENCES task_presets(id)
    );

    CREATE TABLE IF NOT EXISTS crawl_session_events (
      id TEXT PRIMARY KEY,
      crawl_session_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      message TEXT NOT NULL,
      event_data_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (crawl_session_id) REFERENCES crawl_sessions(id)
    );

    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY,
      platform_video_id TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL,
      author_account_id TEXT,
      author_handle TEXT,
      caption TEXT,
      duration_seconds INTEGER,
      publish_timestamp TEXT,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      last_access_state TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_candidates (
      id TEXT PRIMARY KEY,
      sourcing_task_id TEXT NOT NULL,
      video_id TEXT NOT NULL,
      latest_crawl_session_id TEXT,
      last_snapshot_id TEXT,
      workflow_state TEXT NOT NULL,
      state_reason TEXT,
      last_seen_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (sourcing_task_id, video_id),
      FOREIGN KEY (sourcing_task_id) REFERENCES sourcing_tasks(id),
      FOREIGN KEY (video_id) REFERENCES videos(id),
      FOREIGN KEY (latest_crawl_session_id) REFERENCES crawl_sessions(id),
      FOREIGN KEY (last_snapshot_id) REFERENCES video_snapshots(id)
    );

    CREATE TABLE IF NOT EXISTS video_keyword_hits (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      keyword TEXT NOT NULL,
      crawl_session_id TEXT,
      source_type TEXT NOT NULL,
      seed_video_id TEXT,
      hit_timestamp TEXT NOT NULL,
      FOREIGN KEY (video_id) REFERENCES videos(id),
      FOREIGN KEY (crawl_session_id) REFERENCES crawl_sessions(id)
    );

    CREATE TABLE IF NOT EXISTS video_snapshots (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      crawl_session_id TEXT,
      snapshot_timestamp TEXT NOT NULL,
      view_count INTEGER,
      like_count INTEGER,
      comment_count INTEGER,
      favorite_count INTEGER,
      share_count INTEGER,
      access_state TEXT NOT NULL,
      status_reason TEXT,
      url TEXT,
      FOREIGN KEY (video_id) REFERENCES videos(id),
      FOREIGN KEY (crawl_session_id) REFERENCES crawl_sessions(id)
    );

    CREATE TABLE IF NOT EXISTS frame_captures (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      snapshot_id TEXT,
      capture_scope TEXT NOT NULL DEFAULT 'video_frame',
      frame_index INTEGER NOT NULL,
      requested_second INTEGER NOT NULL,
      image_path TEXT,
      capture_status TEXT NOT NULL DEFAULT 'failed',
      overlay_text TEXT NOT NULL,
      capture_method TEXT,
      capture_failure_reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (video_id) REFERENCES videos(id),
      FOREIGN KEY (snapshot_id) REFERENCES video_snapshots(id)
    );

    CREATE TABLE IF NOT EXISTS ai_analyses (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      snapshot_id TEXT,
      provider_mode TEXT NOT NULL,
      provider_label TEXT,
      analysis_status TEXT NOT NULL,
      analysis_profile_id TEXT,
      analysis_profile_name TEXT,
      analysis_profile_snapshot_json TEXT,
      is_real_person INTEGER,
      is_realistic_style INTEGER,
      scene_summary TEXT,
      visible_actions_json TEXT NOT NULL DEFAULT '[]',
      contains_product INTEGER,
      contains_baby INTEGER,
      contains_text_overlay INTEGER,
      is_ai_generated INTEGER,
      matched_terms_json TEXT NOT NULL DEFAULT '[]',
      evidence_sources_json TEXT NOT NULL DEFAULT '[]',
      raw_result_json TEXT,
      failure_reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (video_id) REFERENCES videos(id),
      FOREIGN KEY (snapshot_id) REFERENCES video_snapshots(id)
    );

    CREATE TABLE IF NOT EXISTS analysis_evaluations (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      snapshot_id TEXT,
      ai_analysis_id TEXT,
      keyword_context TEXT,
      provider_mode TEXT,
      provider_label TEXT,
      evaluation_status TEXT NOT NULL,
      reviewer_note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (video_id) REFERENCES videos(id),
      FOREIGN KEY (snapshot_id) REFERENCES video_snapshots(id),
      FOREIGN KEY (ai_analysis_id) REFERENCES ai_analyses(id)
    );

    CREATE TABLE IF NOT EXISTS manual_tags (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      tag_name TEXT NOT NULL,
      tag_group TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (video_id) REFERENCES videos(id)
    );
  `)

  ensureColumn(db, 'session_profiles', 'login_state', "login_state TEXT NOT NULL DEFAULT 'unknown'")
  ensureColumn(db, 'session_profiles', 'hidden_in_ui', 'hidden_in_ui INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'session_profiles', 'login_state_detail', 'login_state_detail TEXT')
  ensureColumn(db, 'session_profiles', 'login_state_message', 'login_state_message TEXT')
  ensureColumn(db, 'session_profiles', 'login_state_checked_at', 'login_state_checked_at TEXT')
  ensureColumn(db, 'task_presets', 'hidden_in_ui', 'hidden_in_ui INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'task_presets', 'approved_count_target', 'approved_count_target INTEGER NOT NULL DEFAULT 20')
  ensureColumn(db, 'task_presets', 'collected_count_limit', 'collected_count_limit INTEGER NOT NULL DEFAULT 100')
  ensureColumn(db, 'task_presets', 'analysis_profile_id', 'analysis_profile_id TEXT')
  ensureColumn(db, 'crawl_sessions', 'sourcing_task_id', 'sourcing_task_id TEXT')
  ensureColumn(db, 'crawl_sessions', 'approved_count_target', 'approved_count_target INTEGER NOT NULL DEFAULT 20')
  ensureColumn(db, 'crawl_sessions', 'collected_count_limit', 'collected_count_limit INTEGER NOT NULL DEFAULT 100')
  ensureColumn(db, 'crawl_sessions', 'collected_count', 'collected_count INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'crawl_sessions', 'approved_count', 'approved_count INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'crawl_sessions', 'hidden_in_ui', 'hidden_in_ui INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'crawl_sessions', 'progress_note', 'progress_note TEXT')
  ensureColumn(db, 'crawl_sessions', 'last_error_text', 'last_error_text TEXT')
  ensureColumn(db, 'crawl_sessions', 'analysis_profile_id', 'analysis_profile_id TEXT')
  ensureColumn(db, 'crawl_sessions', 'analysis_profile_name', 'analysis_profile_name TEXT')
  ensureColumn(db, 'crawl_sessions', 'analysis_profile_snapshot_json', 'analysis_profile_snapshot_json TEXT')
  ensureColumn(db, 'crawl_session_events', 'event_data_json', 'event_data_json TEXT')
  ensureColumn(db, 'sourcing_tasks', 'hidden_in_ui', 'hidden_in_ui INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'sourcing_tasks', 'analysis_profile_id', 'analysis_profile_id TEXT')
  ensureColumn(db, 'sourcing_tasks', 'analysis_profile_name', 'analysis_profile_name TEXT')
  ensureColumn(db, 'sourcing_tasks', 'analysis_profile_snapshot_json', 'analysis_profile_snapshot_json TEXT')
  ensureColumn(db, 'ai_analyses', 'failure_reason', 'failure_reason TEXT')
  ensureColumn(db, 'ai_analyses', 'is_ai_generated', 'is_ai_generated INTEGER')
  ensureColumn(db, 'ai_analyses', 'analysis_profile_id', 'analysis_profile_id TEXT')
  ensureColumn(db, 'ai_analyses', 'analysis_profile_name', 'analysis_profile_name TEXT')
  ensureColumn(db, 'ai_analyses', 'analysis_profile_snapshot_json', 'analysis_profile_snapshot_json TEXT')
  ensureColumn(db, 'frame_captures', 'capture_scope', "capture_scope TEXT NOT NULL DEFAULT 'video_frame'")
  ensureColumn(db, 'frame_captures', 'capture_status', "capture_status TEXT NOT NULL DEFAULT 'failed'")
  ensureColumn(db, 'frame_captures', 'capture_method', 'capture_method TEXT')
  ensureColumn(db, 'frame_captures', 'capture_failure_reason', 'capture_failure_reason TEXT')

  db.exec(`
    UPDATE task_presets
    SET collected_count_limit = CASE
      WHEN collected_count_limit IS NULL OR collected_count_limit <= 0 THEN target_new_videos
      ELSE collected_count_limit
    END,
    approved_count_target = CASE
      WHEN approved_count_target IS NULL OR approved_count_target <= 0 THEN CASE
        WHEN target_new_videos >= 20 THEN 20
        WHEN target_new_videos > 0 THEN target_new_videos
        ELSE 20
      END
      ELSE approved_count_target
    END
  `)
}

function normalizeLegacyUiContent(db: DatabaseSync) {
  db.exec(`
    UPDATE task_presets
    SET name = '探索 / 20 条通过 / 100 条采集上限'
    WHERE name = 'Discovery / 20 approved / 100 collected';

    UPDATE task_presets
    SET name = '本地视觉 / 10 条新视频'
    WHERE name = 'Local Vision / 10 new videos';

    UPDATE task_presets
    SET name = '探索 / 100 条新视频'
    WHERE name = 'Discovery / 100 new videos';

    UPDATE session_profiles
    SET name = 'TikTok Edge 干净登录档案'
    WHERE name = 'TikTok Edge Clean Login';

    UPDATE session_profiles
    SET notes = '用于在绑定采集任务前，先完成一次干净的 TikTok 手动登录。'
    WHERE notes = 'Created for clean manual TikTok login before binding crawl tasks.';

    UPDATE session_profiles
    SET login_state_message = '已在 TikTok 首页打开保存的浏览器档案。请在该窗口完成手动登录，然后点击“刷新状态”验证会话。'
    WHERE login_state_message = 'Opened the saved browser profile on the TikTok home page. Finish manual login in that window, then use refresh status to verify the session.';

    UPDATE session_profiles
    SET login_state_message = '该账号已存在对应会话档案，已直接复用。'
    WHERE login_state_message = 'Reused the existing session profile for this account.';
  `)
}

function ensureDefaultPreset(db: DatabaseSync) {
  const row = db.prepare('SELECT COUNT(*) AS total FROM task_presets').get() as {
    total: number
  }

  if (row.total > 0) {
    return
  }

  const now = new Date().toISOString()
  db.prepare(`
      INSERT INTO task_presets (
        id,
        name,
        keyword_text,
        target_new_videos,
        approved_count_target,
        collected_count_limit,
        max_duration_seconds,
        frame_timestamps_json,
        ai_provider_mode,
        capture_comments,
        comments_limit,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      'preset-default-discovery',
      '探索 / 20 条通过 / 100 条采集上限',
      '',
      100,
      20,
      100,
      25,
      JSON.stringify([1, 3, 8]),
      'off',
      1,
      3,
      now,
      now,
    )
}

function ensureDefaultAnalysisProfile(db: DatabaseSync) {
  const now = new Date().toISOString()
  const existingById = db
    .prepare('SELECT id FROM analysis_profiles WHERE id = ? LIMIT 1')
    .get(DEFAULT_ANALYSIS_PROFILE_ID) as { id?: string } | undefined

  if (!existingById) {
    db.prepare(`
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
      DEFAULT_ANALYSIS_PROFILE_ID,
      DEFAULT_ANALYSIS_PROFILE_NAME,
      DEFAULT_ANALYSIS_PROFILE_DESCRIPTION,
      DEFAULT_ANALYSIS_PROFILE_PROMPT_INSTRUCTIONS,
      DEFAULT_ANALYSIS_PROFILE_JSON_SCHEMA_HINT,
      DEFAULT_ANALYSIS_PROFILE_ACCEPTANCE_NOTES,
      1,
      0,
      now,
      now,
    )
  }

  db.prepare(`
    UPDATE analysis_profiles
    SET
      is_default = CASE WHEN id = ? THEN 1 ELSE 0 END,
      hidden_in_ui = CASE WHEN id = ? THEN 0 ELSE hidden_in_ui END,
      updated_at = CASE WHEN id = ? THEN ? ELSE updated_at END
  `).run(
    DEFAULT_ANALYSIS_PROFILE_ID,
    DEFAULT_ANALYSIS_PROFILE_ID,
    DEFAULT_ANALYSIS_PROFILE_ID,
    now,
  )
}

export function getDb() {
  if (!database) {
    const dataDirectory = join(process.cwd(), '.data')
    mkdirSync(dataDirectory, { recursive: true })
    database = new DatabaseSync(join(dataDirectory, 'tkcclto.sqlite'), {
      timeout: 5000,
      enableForeignKeyConstraints: true,
    })
    database.exec('PRAGMA busy_timeout = 5000;')
    createSchema(database)
    ensureDefaultPreset(database)
    ensureDefaultAnalysisProfile(database)
  }

  normalizeLegacyUiContent(database)

  return database
}

export function resetDbForTests() {
  if (!database) {
    return
  }

  try {
    database.close()
  } catch {
    // ignore close failures in test cleanup
  }

  database = null
}
