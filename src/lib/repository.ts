import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { DEFAULT_ANALYSIS_PROFILE_ID, getDb } from '@/lib/db'
import { auditPerVideoEventSequence, getPerVideoAuditKey } from '@/lib/crawl/per-video-event-audit'
import type { ExistingTaskCandidateLookup } from '@/lib/crawl/continuation-deduplication'
import { computeGrowthMetrics } from '@/lib/domain/video-metrics'
import type { CrawlSessionEventCount } from '@/lib/runtime/run-status-summary'
import type {
  AnalysisProfile,
  AnalysisProfileSnapshot,
  AiAnalysisRecord,
  AnalysisEvaluationRecord,
  CandidateWorkflowState,
  CrawlSession,
  CrawlSessionEvent,
  CrawlSessionEventData,
  CrawlSessionStatus,
  DashboardData,
  DashboardSummary,
  FocusedRunEvidenceSelection,
  MonitoredAccount,
  ReviewFrameCapture,
  ReviewVideoRow,
  SessionProfile,
  SourcingTask,
  SourcingTaskCandidate,
  SourcingTaskStatus,
  TaskPreset,
  VideoAccessState,
  VideoRecord,
  VideoSnapshot,
} from '@/lib/types'

function nowIso() {
  return new Date().toISOString()
}

function firstNonEmpty(...values: Array<string | null | undefined>) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }

  return null
}

function toProfileKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function normalizePlatformUsername(value: string | null | undefined) {
  const normalized = (value ?? '').trim().replace(/^@+/, '').toLowerCase()
  return normalized || null
}

function parseBoolean(value: number) {
  return value === 1
}

function parseAiMode(value: string): TaskPreset['aiProviderMode'] {
  if (value === 'local' || value === 'cloud' || value === 'off') {
    return value
  }

  return 'off'
}

function isFiniteNumberArrayItem(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isStringArrayItem(value: unknown): value is string {
  return typeof value === 'string'
}

function parseJsonArray<T>(
  value: unknown,
  fallback: T[],
  isArrayItem: (item: unknown) => item is T,
) {
  const rawValue = String(value ?? '')

  try {
    const parsed = JSON.parse(rawValue) as unknown
    if (!Array.isArray(parsed) || !parsed.every(isArrayItem)) {
      return [...fallback]
    }

    return parsed
  } catch {
    return [...fallback]
  }
}

function normalizeProfileText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function parseAnalysisProfileSnapshotJson(value: string | null | undefined): AnalysisProfileSnapshot | null {
  if (!value) {
    return null
  }

  try {
    const parsed = JSON.parse(value) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }

    const id = typeof parsed.id === 'string' ? parsed.id : ''
    const name = typeof parsed.name === 'string' ? parsed.name : ''
    if (!id || !name) {
      return null
    }

    return {
      id,
      name,
      description: normalizeProfileText(parsed.description),
      promptInstructions: normalizeProfileText(parsed.promptInstructions),
      jsonSchemaHint: normalizeProfileText(parsed.jsonSchemaHint),
      acceptanceNotes: normalizeProfileText(parsed.acceptanceNotes),
      isDefault: parsed.isDefault === true,
    }
  } catch {
    return null
  }
}

function serializeAnalysisProfileSnapshot(snapshot: AnalysisProfileSnapshot) {
  return JSON.stringify(snapshot)
}

function buildAnalysisProfileSnapshot(profile: AnalysisProfile): AnalysisProfileSnapshot {
  return {
    id: profile.id,
    name: profile.name,
    description: profile.description,
    promptInstructions: profile.promptInstructions,
    jsonSchemaHint: profile.jsonSchemaHint,
    acceptanceNotes: profile.acceptanceNotes,
    isDefault: profile.isDefault,
  }
}

function parseAnalysisProfileRow(row: Record<string, unknown>): AnalysisProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    description: normalizeProfileText(row.description),
    promptInstructions: normalizeProfileText(row.prompt_instructions),
    jsonSchemaHint: normalizeProfileText(row.json_schema_hint),
    acceptanceNotes: normalizeProfileText(row.acceptance_notes),
    isDefault: Number(row.is_default ?? 0) === 1,
    hiddenInUi: Number(row.hidden_in_ui ?? 0) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function parsePresetRow(row: Record<string, unknown>): TaskPreset {
  return {
    id: String(row.id),
    name: String(row.name),
    keywordText: String(row.keyword_text),
    approvedCountTarget: Number(row.approved_count_target ?? 20),
    collectedCountLimit: Number(row.collected_count_limit ?? row.target_new_videos ?? 100),
    maxDurationSeconds: Number(row.max_duration_seconds),
    frameTimestamps: parseJsonArray(row.frame_timestamps_json, [1, 3, 8], isFiniteNumberArrayItem),
    aiProviderMode: parseAiMode(String(row.ai_provider_mode)),
    captureComments: parseBoolean(Number(row.capture_comments)),
    commentsLimit: Number(row.comments_limit),
    analysisProfileId: row.analysis_profile_id ? String(row.analysis_profile_id) : null,
    analysisProfileName: row.analysis_profile_name ? String(row.analysis_profile_name) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function parseSessionRow(row: Record<string, unknown>): SessionProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    platformUsername: row.platform_username ? String(row.platform_username) : null,
    browserEngine: String(row.browser_engine) as SessionProfile['browserEngine'],
    profileDirName: String(row.profile_dir_name),
    notes: row.notes ? String(row.notes) : null,
    isActive: parseBoolean(Number(row.is_active)),
    loginState: String(row.login_state ?? 'unknown') as SessionProfile['loginState'],
    loginStateDetail: row.login_state_detail ? String(row.login_state_detail) as SessionProfile['loginStateDetail'] : null,
    loginStateMessage: row.login_state_message ? String(row.login_state_message) : null,
    loginStateCheckedAt: row.login_state_checked_at ? String(row.login_state_checked_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function parseAccountRow(row: Record<string, unknown>): MonitoredAccount {
  return {
    id: String(row.id),
    handle: String(row.handle),
    displayName: row.display_name ? String(row.display_name) : null,
    monitoringStatus: String(row.monitoring_status),
    notes: row.notes ? String(row.notes) : null,
    createdAt: String(row.created_at),
  }
}

function parseSourcingTaskRow(row: Record<string, unknown>): SourcingTask {
  return {
    id: String(row.id),
    name: String(row.name),
    sessionProfileId: row.session_profile_id ? String(row.session_profile_id) : null,
    presetId: row.preset_id ? String(row.preset_id) : null,
    sessionProfileName: row.session_profile_name ? String(row.session_profile_name) : null,
    presetName: row.preset_name ? String(row.preset_name) : null,
    analysisProfileId: row.analysis_profile_id ? String(row.analysis_profile_id) : null,
    analysisProfileName: row.analysis_profile_name ? String(row.analysis_profile_name) : null,
    analysisProfileSnapshotJson: row.analysis_profile_snapshot_json
      ? String(row.analysis_profile_snapshot_json)
      : null,
    keywordText: String(row.keyword_text),
    approvedCountTarget: Number(row.approved_count_target),
    collectedCountLimit: Number(row.collected_count_limit),
    collectedCount: Number(row.collected_count),
    queuedCount: Number(row.queued_count),
    triagedOutCount: Number(row.triaged_out_count),
    enrichingCount: Number(row.enriching_count),
    readyForReviewCount: Number(row.ready_for_review_count),
    approvedCount: Number(row.approved_count),
    rejectedCount: Number(row.rejected_count),
    retryNeededCount: Number(row.retry_needed_count),
    status: String(row.status) as SourcingTaskStatus,
    progressNote: row.progress_note ? String(row.progress_note) : null,
    startedAt: row.started_at ? String(row.started_at) : null,
    finishedAt: row.finished_at ? String(row.finished_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function parseTaskCandidateRow(row: Record<string, unknown>): SourcingTaskCandidate {
  return {
    id: String(row.id),
    sourcingTaskId: String(row.sourcing_task_id),
    videoId: String(row.video_id),
    latestCrawlSessionId: row.latest_crawl_session_id ? String(row.latest_crawl_session_id) : null,
    lastSnapshotId: row.last_snapshot_id ? String(row.last_snapshot_id) : null,
    workflowState: String(row.workflow_state) as CandidateWorkflowState,
    stateReason: row.state_reason ? String(row.state_reason) : null,
    lastSeenAt: String(row.last_seen_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function parseCrawlSessionRow(row: Record<string, unknown>): CrawlSession {
  return {
    id: String(row.id),
    sourcingTaskId: row.sourcing_task_id ? String(row.sourcing_task_id) : null,
    sourcingTaskName: row.sourcing_task_name ? String(row.sourcing_task_name) : null,
    sessionProfileId: row.session_profile_id ? String(row.session_profile_id) : null,
    presetId: row.preset_id ? String(row.preset_id) : null,
    sessionProfileName: row.session_profile_name ? String(row.session_profile_name) : null,
    presetName: row.preset_name ? String(row.preset_name) : null,
    analysisProfileId: row.analysis_profile_id ? String(row.analysis_profile_id) : null,
    analysisProfileName: row.analysis_profile_name ? String(row.analysis_profile_name) : null,
    analysisProfileSnapshotJson: row.analysis_profile_snapshot_json
      ? String(row.analysis_profile_snapshot_json)
      : null,
    keywordText: String(row.keyword_text),
    approvedCountTarget: Number(row.approved_count_target ?? 20),
    collectedCountLimit: Number(row.collected_count_limit ?? row.target_new_videos ?? 100),
    collectedCount: Number(row.collected_count ?? row.discovered_unique_count ?? 0),
    approvedCount: Number(row.approved_count ?? 0),
    maxDurationSeconds: Number(row.max_duration_seconds ?? 25),
    seenTotalCount: Number(row.seen_total_count),
    discoveredUniqueCount: Number(row.discovered_unique_count ?? row.collected_count ?? 0),
    duplicatesCount: Number(row.duplicates_count),
    skippedDurationCount: Number(row.skipped_duration_count),
    inaccessibleCount: Number(row.inaccessible_count),
    status: String(row.status) as CrawlSessionStatus,
    sourceContext: String(row.source_context),
    progressNote: row.progress_note ? String(row.progress_note) : null,
    lastErrorText: row.last_error_text ? String(row.last_error_text) : null,
    startedAt: row.started_at ? String(row.started_at) : null,
    finishedAt: row.finished_at ? String(row.finished_at) : null,
    createdAt: String(row.created_at),
  }
}

function parseOptionalEventData(value: unknown): CrawlSessionEventData | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return null
  }

  try {
    const parsed = JSON.parse(value) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }

    return parsed as CrawlSessionEventData
  } catch {
    return null
  }
}

function serializeEventData(eventData?: CrawlSessionEventData | null) {
  if (!eventData) {
    return null
  }

  return JSON.stringify(eventData)
}

function parseEventRow(row: Record<string, unknown>): CrawlSessionEvent {
  const eventDataJson = typeof row.event_data_json === 'string' ? row.event_data_json : null
  return {
    id: String(row.id),
    crawlSessionId: String(row.crawl_session_id),
    eventType: String(row.event_type),
    message: String(row.message),
    eventData: parseOptionalEventData(eventDataJson),
    eventDataJson,
    createdAt: String(row.created_at),
  }
}

function parseVideoRow(row: Record<string, unknown>): VideoRecord {
  return {
    id: String(row.id),
    platformVideoId: String(row.platform_video_id),
    url: String(row.url),
    authorHandle: row.author_handle ? String(row.author_handle) : null,
    authorAccountId: row.author_account_id ? String(row.author_account_id) : null,
    caption: row.caption ? String(row.caption) : null,
    durationSeconds: row.duration_seconds == null ? null : Number(row.duration_seconds),
    publishTimestamp: row.publish_timestamp ? String(row.publish_timestamp) : null,
    firstSeenAt: String(row.first_seen_at),
    lastSeenAt: String(row.last_seen_at),
    lastAccessState: String(row.last_access_state) as VideoRecord['lastAccessState'],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function parseSnapshotRow(row: Record<string, unknown>): VideoSnapshot {
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    crawlSessionId: row.crawl_session_id ? String(row.crawl_session_id) : null,
    snapshotTimestamp: String(row.snapshot_timestamp),
    viewCount: row.view_count == null ? null : Number(row.view_count),
    likeCount: row.like_count == null ? null : Number(row.like_count),
    commentCount: row.comment_count == null ? null : Number(row.comment_count),
    favoriteCount: row.favorite_count == null ? null : Number(row.favorite_count),
    shareCount: row.share_count == null ? null : Number(row.share_count),
    accessState: String(row.access_state) as VideoSnapshot['accessState'],
    statusReason: row.status_reason ? String(row.status_reason) : null,
    url: row.url ? String(row.url) : null,
  }
}

function parseAiAnalysisRow(row: Record<string, unknown>): AiAnalysisRecord {
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    snapshotId: row.snapshot_id ? String(row.snapshot_id) : null,
    providerMode: String(row.provider_mode) as AiAnalysisRecord['providerMode'],
    providerLabel: row.provider_label ? String(row.provider_label) : null,
    analysisStatus: String(row.analysis_status) as AiAnalysisRecord['analysisStatus'],
    analysisProfileId: row.analysis_profile_id ? String(row.analysis_profile_id) : null,
    analysisProfileName: row.analysis_profile_name ? String(row.analysis_profile_name) : null,
    analysisProfileSnapshotJson: row.analysis_profile_snapshot_json
      ? String(row.analysis_profile_snapshot_json)
      : null,
    isRealPerson: row.is_real_person == null ? null : Number(row.is_real_person) === 1,
    isRealisticStyle: row.is_realistic_style == null ? null : Number(row.is_realistic_style) === 1,
    sceneSummary: row.scene_summary ? String(row.scene_summary) : null,
    visibleActions: parseJsonArray(row.visible_actions_json, [], isStringArrayItem),
    containsProduct: row.contains_product == null ? null : Number(row.contains_product) === 1,
    containsBaby: row.contains_baby == null ? null : Number(row.contains_baby) === 1,
    containsTextOverlay: row.contains_text_overlay == null ? null : Number(row.contains_text_overlay) === 1,
    isAiGenerated: row.is_ai_generated == null ? null : Number(row.is_ai_generated) === 1,
    matchedTerms: parseJsonArray(row.matched_terms_json, [], isStringArrayItem),
    evidenceSources: parseJsonArray(row.evidence_sources_json, [], isStringArrayItem),
    rawResultJson: row.raw_result_json ? String(row.raw_result_json) : null,
    failureReason: row.failure_reason ? String(row.failure_reason) : null,
    createdAt: String(row.created_at),
  }
}

function parseEvaluationRow(row: Record<string, unknown>): AnalysisEvaluationRecord {
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    snapshotId: row.snapshot_id ? String(row.snapshot_id) : null,
    aiAnalysisId: row.ai_analysis_id ? String(row.ai_analysis_id) : null,
    keywordContext: row.keyword_context ? String(row.keyword_context) : null,
    providerMode: row.provider_mode
      ? (String(row.provider_mode) as AnalysisEvaluationRecord['providerMode'])
      : null,
    providerLabel: row.provider_label ? String(row.provider_label) : null,
    evaluationStatus: String(row.evaluation_status) as AnalysisEvaluationRecord['evaluationStatus'],
    reviewerNote: row.reviewer_note ? String(row.reviewer_note) : null,
    createdAt: String(row.created_at),
  }
}

export function listAnalysisProfiles() {
  const db = getDb()
  const rows = db
    .prepare(
      'SELECT * FROM analysis_profiles WHERE COALESCE(hidden_in_ui, 0) = 0 ORDER BY is_default DESC, updated_at DESC',
    )
    .all() as Record<string, unknown>[]

  return rows.map(parseAnalysisProfileRow)
}

export function getAnalysisProfileById(analysisProfileId: string) {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM analysis_profiles WHERE id = ? LIMIT 1')
    .get(analysisProfileId) as Record<string, unknown> | undefined

  return row ? parseAnalysisProfileRow(row) : null
}

export function getDefaultAnalysisProfile() {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM analysis_profiles WHERE id = ? LIMIT 1')
    .get(DEFAULT_ANALYSIS_PROFILE_ID) as Record<string, unknown> | undefined

  if (row) {
    return parseAnalysisProfileRow(row)
  }

  const fallback = db
    .prepare('SELECT * FROM analysis_profiles WHERE is_default = 1 LIMIT 1')
    .get() as Record<string, unknown> | undefined
  if (!fallback) {
    throw new Error('No analysis profiles are available.')
  }

  return parseAnalysisProfileRow(fallback)
}

export function resolveEffectiveAnalysisProfile(
  analysisProfileId: string | null | undefined,
  snapshotJson?: string | null,
) {
  const snapshot = parseAnalysisProfileSnapshotJson(snapshotJson ?? null)
  if (snapshot) {
    const profile = getAnalysisProfileById(snapshot.id)
    if (profile) {
      return {
        profile,
        snapshot,
        snapshotJson: serializeAnalysisProfileSnapshot(snapshot),
      }
    }

    return {
      profile: {
        ...snapshot,
        hiddenInUi: false,
        createdAt: '',
        updatedAt: '',
      },
      snapshot,
      snapshotJson: serializeAnalysisProfileSnapshot(snapshot),
    }
  }

  const profile = analysisProfileId ? getAnalysisProfileById(analysisProfileId) : null
  const effectiveProfile = profile ?? getDefaultAnalysisProfile()
  const effectiveSnapshot = buildAnalysisProfileSnapshot(effectiveProfile)

  return {
    profile: effectiveProfile,
    snapshot: effectiveSnapshot,
    snapshotJson: serializeAnalysisProfileSnapshot(effectiveSnapshot),
  }
}

export function createAnalysisProfile(input: {
  name: string
  description: string
  promptInstructions: string
  jsonSchemaHint: string
  acceptanceNotes: string
}) {
  const db = getDb()
  const id = randomUUID()
  const now = nowIso()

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
    id,
    input.name.trim(),
    input.description.trim(),
    input.promptInstructions.trim(),
    input.jsonSchemaHint.trim(),
    input.acceptanceNotes.trim(),
    0,
    0,
    now,
    now,
  )

  return getAnalysisProfileById(id)
}

export function updateAnalysisProfile(input: {
  analysisProfileId: string
  name: string
  description: string
  promptInstructions: string
  jsonSchemaHint: string
  acceptanceNotes: string
}) {
  const db = getDb()
  const now = nowIso()

  db.prepare(`
    UPDATE analysis_profiles
    SET
      name = ?,
      description = ?,
      prompt_instructions = ?,
      json_schema_hint = ?,
      acceptance_notes = ?,
      updated_at = ?
    WHERE id = ?
  `).run(
    input.name.trim(),
    input.description.trim(),
    input.promptInstructions.trim(),
    input.jsonSchemaHint.trim(),
    input.acceptanceNotes.trim(),
    now,
    input.analysisProfileId,
  )

  return getAnalysisProfileById(input.analysisProfileId)
}

export function hideAnalysisProfile(analysisProfileId: string) {
  const db = getDb()
  const profile = getAnalysisProfileById(analysisProfileId)
  if (!profile) {
    return
  }

  if (profile.isDefault) {
    throw new Error('Cannot hide the default analysis profile.')
  }

  db.prepare(`
    UPDATE analysis_profiles
    SET
      hidden_in_ui = 1,
      updated_at = ?
    WHERE id = ?
  `).run(nowIso(), analysisProfileId)
}

function withEffectivePresetProfile(preset: TaskPreset | null) {
  if (!preset) {
    return null
  }

  const resolved = resolveEffectiveAnalysisProfile(preset.analysisProfileId)
  return {
    ...preset,
    analysisProfileId: resolved.profile.id,
    analysisProfileName: resolved.profile.name,
  }
}

function withEffectiveTaskProfile(task: SourcingTask | null) {
  if (!task) {
    return null
  }

  const resolved = resolveEffectiveAnalysisProfile(task.analysisProfileId, task.analysisProfileSnapshotJson)
  return {
    ...task,
    analysisProfileId: resolved.snapshot.id,
    analysisProfileName: task.analysisProfileName ?? resolved.snapshot.name,
    analysisProfileSnapshotJson: resolved.snapshotJson,
  }
}

function withEffectiveRunProfile(run: CrawlSession | null) {
  if (!run) {
    return null
  }

  const resolved = resolveEffectiveAnalysisProfile(run.analysisProfileId, run.analysisProfileSnapshotJson)
  return {
    ...run,
    analysisProfileId: resolved.snapshot.id,
    analysisProfileName: run.analysisProfileName ?? resolved.snapshot.name,
    analysisProfileSnapshotJson: resolved.snapshotJson,
  }
}

function withEffectiveAiAnalysisProfile(aiAnalysis: AiAnalysisRecord | null) {
  if (!aiAnalysis) {
    return null
  }

  const resolved = resolveEffectiveAnalysisProfile(
    aiAnalysis.analysisProfileId,
    aiAnalysis.analysisProfileSnapshotJson,
  )
  return {
    ...aiAnalysis,
    analysisProfileId: resolved.snapshot.id,
    analysisProfileName: aiAnalysis.analysisProfileName ?? resolved.snapshot.name,
    analysisProfileSnapshotJson: resolved.snapshotJson,
  }
}

export function listSessionProfiles() {
  const db = getDb()
  const rows = db
    .prepare('SELECT * FROM session_profiles WHERE COALESCE(hidden_in_ui, 0) = 0 ORDER BY is_active DESC, updated_at DESC')
    .all() as Record<string, unknown>[]

  return rows.map(parseSessionRow)
}

export function getSessionProfileById(sessionId: string) {
  const db = getDb()
  const row = db.prepare('SELECT * FROM session_profiles WHERE id = ? LIMIT 1').get(sessionId) as
    | Record<string, unknown>
    | undefined

  return row ? parseSessionRow(row) : null
}

export function getActiveSessionProfile() {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM session_profiles WHERE is_active = 1 AND COALESCE(hidden_in_ui, 0) = 0 ORDER BY updated_at DESC LIMIT 1')
    .get() as Record<string, unknown> | undefined

  return row ? parseSessionRow(row) : null
}

export function createSessionProfile(input: {
  name: string
  platformUsername: string
  browserEngine: SessionProfile['browserEngine']
  notes: string
}) {
  const db = getDb()
  const now = nowIso()
  const normalizedPlatformUsername = normalizePlatformUsername(input.platformUsername)

  if (normalizedPlatformUsername) {
    const existingRow = db
      .prepare('SELECT * FROM session_profiles WHERE lower(platform_username) = ? LIMIT 1')
      .get(normalizedPlatformUsername) as Record<string, unknown> | undefined

    if (existingRow) {
      return {
        session: parseSessionRow(existingRow),
        reusedExisting: true,
      }
    }
  }

  const id = randomUUID()
  const profileKey = `${toProfileKey(input.name)}-${id.slice(0, 8)}`

  db.prepare(`
      INSERT INTO session_profiles (
        id,
        name,
        platform_username,
        browser_engine,
        profile_dir_name,
        notes,
        is_active,
        hidden_in_ui,
        login_state,
        login_state_detail,
        login_state_message,
        login_state_checked_at,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      input.name,
      normalizedPlatformUsername,
      input.browserEngine,
      profileKey,
      input.notes || null,
      0,
      0,
      'unknown',
      null,
      normalizedPlatformUsername
        ? `已为 @${normalizedPlatformUsername} 创建会话档案，当前登录状态尚未验证。`
        : '已创建会话档案，当前登录状态尚未验证。',
      null,
      now,
      now,
    )

  return {
    session: getSessionProfileById(id),
    reusedExisting: false,
  }
}

export function updateSessionProfileLoginState(input: {
  sessionId: string
  loginState: SessionProfile['loginState']
  loginStateDetail?: SessionProfile['loginStateDetail'] | null
  message: string | null
}) {
  const db = getDb()
  const now = nowIso()

  db.prepare(
    'UPDATE session_profiles SET login_state = ?, login_state_detail = ?, login_state_message = ?, login_state_checked_at = ?, updated_at = ? WHERE id = ?',
  ).run(input.loginState, input.loginStateDetail ?? null, input.message, now, now, input.sessionId)
}

export function updateSessionProfile(input: {
  sessionId: string
  name: string
  platformUsername: string
  browserEngine: SessionProfile['browserEngine']
  notes: string
}) {
  const db = getDb()
  const now = nowIso()
  const normalizedPlatformUsername = normalizePlatformUsername(input.platformUsername)

  db.prepare(`
      UPDATE session_profiles
      SET
        name = ?,
        platform_username = ?,
        browser_engine = ?,
        notes = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
    input.name.trim(),
    normalizedPlatformUsername,
    input.browserEngine,
    input.notes.trim() || null,
    now,
    input.sessionId,
  )
}

export function setActiveSessionProfile(sessionId: string) {
  const db = getDb()
  const now = nowIso()
  db.exec('UPDATE session_profiles SET is_active = 0')
  db.prepare('UPDATE session_profiles SET is_active = 1, updated_at = ? WHERE id = ?').run(
    now,
    sessionId,
  )
}

export function hideSessionProfile(sessionId: string) {
  const db = getDb()
  const now = nowIso()

  db.prepare(`
      UPDATE session_profiles
      SET
        hidden_in_ui = 1,
        is_active = 0,
        updated_at = ?
      WHERE id = ?
    `).run(now, sessionId)
}

export function listTaskPresets() {
  const db = getDb()
  const rows = db
    .prepare(`
      SELECT
        task_presets.*,
        analysis_profiles.name AS analysis_profile_name
      FROM task_presets
      LEFT JOIN analysis_profiles ON analysis_profiles.id = task_presets.analysis_profile_id
      WHERE COALESCE(task_presets.hidden_in_ui, 0) = 0
      ORDER BY task_presets.updated_at DESC
    `)
    .all() as Record<string, unknown>[]

  return rows.map((row) => withEffectivePresetProfile(parsePresetRow(row))!)
}

export function getTaskPresetById(presetId: string) {
  const db = getDb()
  const row = db
    .prepare(`
      SELECT
        task_presets.*,
        analysis_profiles.name AS analysis_profile_name
      FROM task_presets
      LEFT JOIN analysis_profiles ON analysis_profiles.id = task_presets.analysis_profile_id
      WHERE task_presets.id = ?
      LIMIT 1
    `)
    .get(presetId) as Record<string, unknown> | undefined

  return withEffectivePresetProfile(row ? parsePresetRow(row) : null)
}

export function createTaskPreset(input: {
  name: string
  keywordText: string
  approvedCountTarget: number
  collectedCountLimit: number
  maxDurationSeconds: number
  frameTimestamps: number[]
  aiProviderMode: TaskPreset['aiProviderMode']
  captureComments: boolean
  commentsLimit: number
  analysisProfileId?: string | null
}) {
  const db = getDb()
  const id = randomUUID()
  const now = nowIso()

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
    `)
    .run(
      id,
      input.name,
      input.keywordText,
      input.collectedCountLimit,
      0,
      input.approvedCountTarget,
      input.collectedCountLimit,
      input.maxDurationSeconds,
      JSON.stringify(input.frameTimestamps),
      input.aiProviderMode,
      input.captureComments ? 1 : 0,
      input.commentsLimit,
      input.analysisProfileId ?? null,
      now,
      now,
    )
}

export function updateTaskPreset(input: {
  presetId: string
  name: string
  keywordText: string
  approvedCountTarget: number
  collectedCountLimit: number
  maxDurationSeconds: number
  frameTimestamps: number[]
  aiProviderMode: TaskPreset['aiProviderMode']
  captureComments: boolean
  commentsLimit: number
  analysisProfileId?: string | null
}) {
  const db = getDb()
  const now = nowIso()

  db.prepare(`
      UPDATE task_presets
      SET
        name = ?,
        keyword_text = ?,
        target_new_videos = ?,
        approved_count_target = ?,
        collected_count_limit = ?,
        max_duration_seconds = ?,
        frame_timestamps_json = ?,
        ai_provider_mode = ?,
        capture_comments = ?,
        comments_limit = ?,
        analysis_profile_id = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
    input.name.trim(),
    input.keywordText.trim(),
    input.collectedCountLimit,
    input.approvedCountTarget,
    input.collectedCountLimit,
    input.maxDurationSeconds,
    JSON.stringify(input.frameTimestamps),
    input.aiProviderMode,
    input.captureComments ? 1 : 0,
    input.commentsLimit,
    input.analysisProfileId ?? null,
    now,
    input.presetId,
  )
}

export function hideTaskPreset(presetId: string) {
  const db = getDb()
  const now = nowIso()

  db.prepare(`
      UPDATE task_presets
      SET
        hidden_in_ui = 1,
        updated_at = ?
      WHERE id = ?
    `).run(now, presetId)
}

export function listMonitoredAccounts() {
  const db = getDb()
  const rows = db
    .prepare('SELECT * FROM monitored_accounts ORDER BY created_at DESC')
    .all() as Record<string, unknown>[]

  return rows.map(parseAccountRow)
}

export function createMonitoredAccount(input: {
  handle: string
  displayName: string
  notes: string
}) {
  const db = getDb()
  const id = randomUUID()
  const now = nowIso()

  db.prepare(`
      INSERT INTO monitored_accounts (
        id,
        handle,
        display_name,
        monitoring_status,
        notes,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      input.handle.replace(/^@/, ''),
      input.displayName || null,
      'manual',
      input.notes || null,
      now,
    )
}

function buildSourcingTaskName(keywordText: string, now: string) {
  const date = now.slice(0, 10)
  return `${keywordText || 'keyword'} · ${date}`
}

function recountSourcingTask(sourcingTaskId: string) {
  const db = getDb()
  const counts = db.prepare(`
      SELECT
        COUNT(*) AS collected_count,
        SUM(CASE WHEN workflow_state = 'queued' THEN 1 ELSE 0 END) AS queued_count,
        SUM(CASE WHEN workflow_state = 'triaged_out' THEN 1 ELSE 0 END) AS triaged_out_count,
        SUM(CASE WHEN workflow_state = 'enriching' THEN 1 ELSE 0 END) AS enriching_count,
        SUM(CASE WHEN workflow_state = 'ready_for_review' THEN 1 ELSE 0 END) AS ready_for_review_count,
        SUM(CASE WHEN workflow_state = 'approved' THEN 1 ELSE 0 END) AS approved_count,
        SUM(CASE WHEN workflow_state = 'rejected' THEN 1 ELSE 0 END) AS rejected_count,
        SUM(CASE WHEN workflow_state = 'retry_needed' THEN 1 ELSE 0 END) AS retry_needed_count
      FROM task_candidates
      WHERE sourcing_task_id = ?
    `).get(sourcingTaskId) as Record<string, unknown>

  db.prepare(`
      UPDATE sourcing_tasks
      SET
        collected_count = ?,
        queued_count = ?,
        triaged_out_count = ?,
        enriching_count = ?,
        ready_for_review_count = ?,
        approved_count = ?,
        rejected_count = ?,
        retry_needed_count = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      Number(counts.collected_count ?? 0),
      Number(counts.queued_count ?? 0),
      Number(counts.triaged_out_count ?? 0),
      Number(counts.enriching_count ?? 0),
      Number(counts.ready_for_review_count ?? 0),
      Number(counts.approved_count ?? 0),
      Number(counts.rejected_count ?? 0),
      Number(counts.retry_needed_count ?? 0),
      nowIso(),
      sourcingTaskId,
    )
}

function syncRunCountsFromTask(crawlSessionId: string, sourcingTaskId: string) {
  const task = getSourcingTaskById(sourcingTaskId)
  if (!task) {
    return
  }

  const db = getDb()
  const progressNote =
    task.status === 'approval_target_reached'
      ? `Approval target reached with ${task.approvedCount}/${task.approvedCountTarget} approved candidates.`
      : task.status === 'collected_limit_reached'
        ? `Collection stopped. Approved ${task.approvedCount}/${task.approvedCountTarget}; collected ${task.collectedCount}/${task.collectedCountLimit}. Browser left open.`
        : null

  db.prepare(`
      UPDATE crawl_sessions
      SET
        collected_count = ?,
        approved_count = ?,
        progress_note = COALESCE(?, progress_note)
      WHERE id = ?
    `).run(task.collectedCount, task.approvedCount, progressNote, crawlSessionId)
}

export function refreshCrawlSessionFromTask(input: { crawlSessionId: string; sourcingTaskId: string }) {
  syncRunCountsFromTask(input.crawlSessionId, input.sourcingTaskId)
  return getCrawlSessionById(input.crawlSessionId)
}

export function updateSourcingTaskStatus(
  sourcingTaskId: string,
  status: SourcingTaskStatus,
  options?: {
    progressNote?: string | null
    finished?: boolean
  },
) {
  const db = getDb()
  const finishedAt = options?.finished ? nowIso() : null
  db.prepare(`
      UPDATE sourcing_tasks
      SET
        status = ?,
        progress_note = COALESCE(?, progress_note),
        finished_at = COALESCE(?, finished_at),
        updated_at = ?
      WHERE id = ?
    `).run(status, options?.progressNote ?? null, finishedAt, nowIso(), sourcingTaskId)
}

export function createSourcingTask(input: {
  sessionProfileId: string | null
  presetId: string | null
  keywordText: string
  approvedCountTarget: number
  collectedCountLimit: number
  analysisProfileId?: string | null
  analysisProfileName?: string | null
  analysisProfileSnapshotJson?: string | null
}) {
  const db = getDb()
  const now = nowIso()
  const id = randomUUID()
  const name = buildSourcingTaskName(input.keywordText, now)

  db.prepare(`
      INSERT INTO sourcing_tasks (
        id,
        session_profile_id,
        preset_id,
        analysis_profile_id,
        analysis_profile_name,
        analysis_profile_snapshot_json,
        name,
        keyword_text,
        approved_count_target,
        collected_count_limit,
        status,
        progress_note,
        started_at,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.sessionProfileId,
      input.presetId,
      input.analysisProfileId ?? null,
      input.analysisProfileName ?? null,
      input.analysisProfileSnapshotJson ?? null,
      name,
      input.keywordText,
      input.approvedCountTarget,
      input.collectedCountLimit,
      'active',
      'Sourcing task created and waiting for the first crawl run.',
      now,
      now,
      now,
    )

  return id
}

export function getSourcingTaskById(sourcingTaskId: string) {
  const db = getDb()
  const row = db.prepare(`
      SELECT
        sourcing_tasks.*,
        session_profiles.name AS session_profile_name,
        task_presets.name AS preset_name
      FROM sourcing_tasks
      LEFT JOIN session_profiles ON session_profiles.id = sourcing_tasks.session_profile_id
      LEFT JOIN task_presets ON task_presets.id = sourcing_tasks.preset_id
      WHERE sourcing_tasks.id = ?
      LIMIT 1
    `).get(sourcingTaskId) as Record<string, unknown> | undefined

  return withEffectiveTaskProfile(row ? parseSourcingTaskRow(row) : null)
}

export function listSourcingTasks(limit = 10) {
  const db = getDb()
  const rows = db.prepare(`
      SELECT
        sourcing_tasks.*,
        session_profiles.name AS session_profile_name,
        task_presets.name AS preset_name
      FROM sourcing_tasks
      LEFT JOIN session_profiles ON session_profiles.id = sourcing_tasks.session_profile_id
      LEFT JOIN task_presets ON task_presets.id = sourcing_tasks.preset_id
      WHERE sourcing_tasks.hidden_in_ui = 0
      ORDER BY sourcing_tasks.created_at DESC
      LIMIT ?
    `).all(limit) as Record<string, unknown>[]

  return rows.map((row) => withEffectiveTaskProfile(parseSourcingTaskRow(row))!)
}

export function extendSourcingTaskCollectedLimit(input: {
  sourcingTaskId: string
  additionalCollectedLimit: number
  progressNote?: string | null
}) {
  const db = getDb()
  const additionalCollectedLimit = Math.max(1, Math.trunc(input.additionalCollectedLimit || 0))
  const now = nowIso()

  db.prepare(`
      UPDATE sourcing_tasks
      SET
        collected_count_limit = collected_count_limit + ?,
        status = 'active',
        progress_note = COALESCE(?, progress_note),
        finished_at = NULL,
        updated_at = ?
      WHERE id = ?
    `).run(additionalCollectedLimit, input.progressNote ?? null, now, input.sourcingTaskId)

  return getSourcingTaskById(input.sourcingTaskId)
}

export function updateTaskCandidateWorkflowState(input: {
  candidateId: string
  workflowState: CandidateWorkflowState
  stateReason?: string | null
  lastSnapshotId?: string | null
  latestCrawlSessionId?: string | null
}) {
  const db = getDb()
  const now = nowIso()
  const candidate = getTaskCandidateById(input.candidateId)
  if (!candidate) {
    return null
  }

  db.prepare(`
      UPDATE task_candidates
      SET
        workflow_state = ?,
        state_reason = ?,
        last_snapshot_id = COALESCE(?, last_snapshot_id),
        latest_crawl_session_id = COALESCE(?, latest_crawl_session_id),
        updated_at = ?
      WHERE id = ?
    `).run(
      input.workflowState,
      input.stateReason ?? null,
      input.lastSnapshotId ?? null,
      input.latestCrawlSessionId ?? null,
      now,
      input.candidateId,
    )

  recountSourcingTask(candidate.sourcingTaskId)
  if (candidate.latestCrawlSessionId) {
    syncRunCountsFromTask(candidate.latestCrawlSessionId, candidate.sourcingTaskId)
  }

  return getTaskCandidateById(input.candidateId)
}

export function createRunOwnedEvidenceSnapshotForCandidate(input: {
  candidateId: string
  crawlSessionId: string
  snapshotTimestamp?: string | null
  url: string | null
  accessState: VideoAccessState
  statusReason: string | null
  viewCount: number | null
  likeCount: number | null
  commentCount: number | null
  favoriteCount: number | null
  shareCount: number | null
}) {
  const db = getDb()
  const now = nowIso()
  const candidate = getTaskCandidateById(input.candidateId)
  if (!candidate) {
    throw new Error(`Task candidate ${input.candidateId} was not found for recovery evidence snapshot.`)
  }

  const crawlSession = getCrawlSessionById(input.crawlSessionId)
  if (!crawlSession) {
    throw new Error(`Crawl session ${input.crawlSessionId} was not found for recovery evidence snapshot.`)
  }

  const snapshotId = randomUUID()

  db.exec('BEGIN IMMEDIATE TRANSACTION')

  try {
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
      `)
      .run(
        snapshotId,
        candidate.videoId,
        input.crawlSessionId,
        input.snapshotTimestamp ?? now,
        input.viewCount,
        input.likeCount,
        input.commentCount,
        input.favoriteCount,
        input.shareCount,
        input.accessState,
        input.statusReason,
        input.url,
      )

    db.prepare(`
        UPDATE task_candidates
        SET
          latest_crawl_session_id = ?,
          last_snapshot_id = ?,
          last_seen_at = ?,
          updated_at = ?
        WHERE id = ?
      `)
      .run(input.crawlSessionId, snapshotId, now, now, candidate.id)

    db.prepare(`
        UPDATE videos
        SET
          url = COALESCE(?, url),
          last_seen_at = ?,
          last_access_state = ?,
          updated_at = ?
        WHERE id = ?
      `)
      .run(input.url, now, input.accessState, now, candidate.videoId)

    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // ignore rollback failures so the original error can surface
    }

    throw error
  }

  return {
    candidateId: candidate.id,
    videoId: candidate.videoId,
    snapshotId,
  }
}

function parseReviewFrameCaptureRow(
  row: Record<string, unknown>,
  fallbackScope: 'video_frame' | 'page_context',
): ReviewFrameCapture {
  return {
    captureScope: String(row.capture_scope ?? fallbackScope) as ReviewFrameCapture['captureScope'],
    frameIndex: Number(row.frame_index ?? 0),
    requestedSecond: Number(row.requested_second ?? 0),
    imagePath: row.image_path ? String(row.image_path) : null,
    captureStatus: String(
      row.capture_status ?? (row.image_path ? 'success' : 'failed'),
    ) as ReviewFrameCapture['captureStatus'],
    overlayText: row.overlay_text ? String(row.overlay_text) : 'none',
    captureMethod: row.capture_method ? String(row.capture_method) : null,
    captureFailureReason: row.capture_failure_reason ? String(row.capture_failure_reason) : null,
  }
}

export function repairRecoveryRunEvidenceOwnership(input: {
  sourcingTaskId: string
  crawlSessionId: string
}) {
  const db = getDb()
  const crawlSession = getCrawlSessionById(input.crawlSessionId)
  if (!crawlSession) {
    throw new Error(`Crawl session ${input.crawlSessionId} was not found for recovery evidence repair.`)
  }

  const sourcingTask = getSourcingTaskById(input.sourcingTaskId)
  if (!sourcingTask) {
    throw new Error(`Sourcing task ${input.sourcingTaskId} was not found for recovery evidence repair.`)
  }

  const rows = db
    .prepare(
      `
        SELECT
          task_candidates.id AS candidate_id,
          task_candidates.video_id,
          task_candidates.created_at AS candidate_created_at,
          task_candidates.workflow_state,
          task_candidates.latest_crawl_session_id,
          task_candidates.last_snapshot_id,
          video_snapshots.id AS last_snapshot_id_confirmed,
          video_snapshots.crawl_session_id AS last_snapshot_crawl_session_id,
          video_snapshots.snapshot_timestamp,
          video_snapshots.url,
          video_snapshots.access_state,
          video_snapshots.status_reason,
          video_snapshots.view_count,
          video_snapshots.like_count,
          video_snapshots.comment_count,
          video_snapshots.favorite_count,
          video_snapshots.share_count
        FROM task_candidates
        LEFT JOIN video_snapshots ON video_snapshots.id = task_candidates.last_snapshot_id
        WHERE task_candidates.sourcing_task_id = ?
          AND task_candidates.created_at < ?
          AND task_candidates.latest_crawl_session_id = ?
          AND (
            task_candidates.last_snapshot_id IS NULL
            OR video_snapshots.crawl_session_id IS NULL
            OR video_snapshots.crawl_session_id <> ?
          )
        ORDER BY task_candidates.created_at ASC
      `,
    )
    .all(input.sourcingTaskId, crawlSession.createdAt, input.crawlSessionId, input.crawlSessionId) as Array<{
    candidate_id: string
    video_id: string
    candidate_created_at: string
    workflow_state: string
    latest_crawl_session_id: string | null
    last_snapshot_id: string | null
    last_snapshot_id_confirmed: string | null
    last_snapshot_crawl_session_id: string | null
    snapshot_timestamp: string | null
    url: string | null
    access_state: VideoAccessState | null
    status_reason: string | null
    view_count: number | null
    like_count: number | null
    comment_count: number | null
    favorite_count: number | null
    share_count: number | null
  }>

  const repairedCandidates: Array<{
    candidateId: string
    oldSnapshotId: string | null
    newSnapshotId: string
    movedFrameCaptures: number
    movedAiAnalyses: number
  }> = []

  for (const row of rows) {
    const createdSnapshot = createRunOwnedEvidenceSnapshotForCandidate({
      candidateId: row.candidate_id,
      crawlSessionId: input.crawlSessionId,
      snapshotTimestamp: row.snapshot_timestamp ?? crawlSession.createdAt,
      url: row.url,
      accessState: row.access_state ?? 'active',
      statusReason: row.status_reason,
      viewCount: row.view_count,
      likeCount: row.like_count,
      commentCount: row.comment_count,
      favoriteCount: row.favorite_count,
      shareCount: row.share_count,
    })

    let movedFrameCaptures = 0
    let movedAiAnalyses = 0

    if (row.last_snapshot_id) {
      const updatedFrameResult = db
        .prepare(
          `
            UPDATE frame_captures
            SET snapshot_id = ?
            WHERE video_id = ?
              AND snapshot_id = ?
              AND created_at >= ?
          `,
        )
        .run(createdSnapshot.snapshotId, row.video_id, row.last_snapshot_id, crawlSession.createdAt)
      movedFrameCaptures = Number(updatedFrameResult.changes ?? 0)

      const updatedAnalysisResult = db
        .prepare(
          `
            UPDATE ai_analyses
            SET snapshot_id = ?
            WHERE video_id = ?
              AND snapshot_id = ?
              AND created_at >= ?
          `,
        )
        .run(createdSnapshot.snapshotId, row.video_id, row.last_snapshot_id, crawlSession.createdAt)
      movedAiAnalyses = Number(updatedAnalysisResult.changes ?? 0)
    }

    repairedCandidates.push({
      candidateId: row.candidate_id,
      oldSnapshotId: row.last_snapshot_id,
      newSnapshotId: createdSnapshot.snapshotId,
      movedFrameCaptures,
      movedAiAnalyses,
    })
  }

  return {
    sourcingTaskId: sourcingTask.id,
    crawlSessionId: crawlSession.id,
    repairedCandidateCount: repairedCandidates.length,
    repairedCandidates,
  }
}

export function listQueuedCandidatesForSourcingTask(sourcingTaskId: string, limit = 50) {
  const db = getDb()
  const rows = db.prepare(`
      SELECT
        task_candidates.*,
        videos.platform_video_id,
        videos.url,
        videos.author_handle,
        videos.caption,
        videos.duration_seconds
      FROM task_candidates
      INNER JOIN videos ON videos.id = task_candidates.video_id
      WHERE task_candidates.sourcing_task_id = ?
        AND task_candidates.workflow_state = 'queued'
      ORDER BY task_candidates.created_at ASC
      LIMIT ?
    `).all(sourcingTaskId, limit) as Array<Record<string, unknown>>

  return rows.map((row) => ({
    candidate: parseTaskCandidateRow(row),
    platformVideoId: String(row.platform_video_id),
    url: String(row.url),
    authorHandle: row.author_handle ? String(row.author_handle) : null,
    caption: row.caption ? String(row.caption) : null,
    durationSeconds: row.duration_seconds == null ? null : Number(row.duration_seconds),
  }))
}

export function listEvidenceBacklogCandidatesForSourcingTask(sourcingTaskId: string, limit = 50) {
  const db = getDb()
  const rows = db.prepare(`
      SELECT
        task_candidates.*,
        videos.platform_video_id,
        videos.url,
        videos.author_handle,
        videos.caption,
        videos.duration_seconds
      FROM task_candidates
      INNER JOIN videos ON videos.id = task_candidates.video_id
      WHERE task_candidates.sourcing_task_id = ?
        AND task_candidates.workflow_state IN ('retry_needed', 'queued')
      ORDER BY
        CASE task_candidates.workflow_state
          WHEN 'retry_needed' THEN 0
          ELSE 1
        END,
        task_candidates.created_at ASC
      LIMIT ?
    `).all(sourcingTaskId, limit) as Array<Record<string, unknown>>

  return rows.map((row) => ({
    candidate: parseTaskCandidateRow(row),
    platformVideoId: String(row.platform_video_id),
    url: String(row.url),
    authorHandle: row.author_handle ? String(row.author_handle) : null,
    caption: row.caption ? String(row.caption) : null,
    durationSeconds: row.duration_seconds == null ? null : Number(row.duration_seconds),
  }))
}

export function findTaskCandidateForSourcingTaskPlatformVideo(input: {
  sourcingTaskId: string
  platformVideoId: string
}): ExistingTaskCandidateLookup | null {
  const db = getDb()
  const row = db.prepare(`
      SELECT
        videos.id AS video_id,
        videos.platform_video_id,
        task_candidates.id AS candidate_id,
        task_candidates.workflow_state,
        task_candidates.state_reason,
        task_candidates.latest_crawl_session_id,
        task_candidates.last_snapshot_id
      FROM videos
      LEFT JOIN task_candidates
        ON task_candidates.video_id = videos.id
        AND task_candidates.sourcing_task_id = ?
      WHERE videos.platform_video_id = ?
      LIMIT 1
    `).get(input.sourcingTaskId, input.platformVideoId) as Record<string, unknown> | undefined

  if (!row) {
    return null
  }

  const candidateId = row.candidate_id ? String(row.candidate_id) : null

  return {
    candidateId,
    videoId: row.video_id ? String(row.video_id) : null,
    platformVideoId: String(row.platform_video_id),
    workflowState: row.workflow_state ? String(row.workflow_state) as CandidateWorkflowState : null,
    stateReason: row.state_reason ? String(row.state_reason) : null,
    latestCrawlSessionId: row.latest_crawl_session_id ? String(row.latest_crawl_session_id) : null,
    lastSnapshotId: row.last_snapshot_id ? String(row.last_snapshot_id) : null,
    belongsToSourcingTask: candidateId != null,
  }
}

export function createCrawlSession(input: {
  sourcingTaskId: string
  sessionProfileId: string | null
  presetId: string | null
  keywordText: string
  approvedCountTarget: number
  collectedCountLimit: number
  maxDurationSeconds: number
  sourceContext?: string
  analysisProfileId?: string | null
  analysisProfileName?: string | null
  analysisProfileSnapshotJson?: string | null
}) {
  const db = getDb()
  const id = randomUUID()
  const now = nowIso()
  const sourcingTask = getSourcingTaskById(input.sourcingTaskId)

  db.prepare(`
      INSERT INTO crawl_sessions (
        id,
        sourcing_task_id,
        session_profile_id,
        preset_id,
        analysis_profile_id,
        analysis_profile_name,
        analysis_profile_snapshot_json,
        keyword_text,
        target_new_videos,
        approved_count_target,
        collected_count_limit,
        collected_count,
        approved_count,
        max_duration_seconds,
        status,
        source_context,
        started_at,
        created_at,
        progress_note,
        last_error_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      input.sourcingTaskId,
      input.sessionProfileId,
      input.presetId,
      input.analysisProfileId ?? null,
      input.analysisProfileName ?? null,
      input.analysisProfileSnapshotJson ?? null,
      input.keywordText,
      input.collectedCountLimit,
      input.approvedCountTarget,
      input.collectedCountLimit,
      sourcingTask?.collectedCount ?? 0,
      sourcingTask?.approvedCount ?? 0,
      input.maxDurationSeconds,
      'queued',
      input.sourceContext ?? 'keyword_player',
      now,
      now,
      'Run created and waiting for worker launch.',
      null,
    )

  appendCrawlSessionEvent(id, 'queued', `Queued sourcing run for "${input.keywordText}".`)

  return id
}

export function getCrawlSessionById(crawlSessionId: string) {
  const db = getDb()
  const row = db
    .prepare(`
      SELECT
        crawl_sessions.*,
        sourcing_tasks.name AS sourcing_task_name,
        session_profiles.name AS session_profile_name,
        task_presets.name AS preset_name
      FROM crawl_sessions
      LEFT JOIN sourcing_tasks ON sourcing_tasks.id = crawl_sessions.sourcing_task_id
      LEFT JOIN session_profiles ON session_profiles.id = crawl_sessions.session_profile_id
      LEFT JOIN task_presets ON task_presets.id = crawl_sessions.preset_id
      WHERE crawl_sessions.id = ?
      LIMIT 1
    `)
    .get(crawlSessionId) as Record<string, unknown> | undefined

  return withEffectiveRunProfile(row ? parseCrawlSessionRow(row) : null)
}

export function getVisibleCrawlSessionById(crawlSessionId: string) {
  const db = getDb()
  const row = db
    .prepare(`
      SELECT
        crawl_sessions.*,
        sourcing_tasks.name AS sourcing_task_name,
        session_profiles.name AS session_profile_name,
        task_presets.name AS preset_name
      FROM crawl_sessions
      LEFT JOIN sourcing_tasks ON sourcing_tasks.id = crawl_sessions.sourcing_task_id
      LEFT JOIN session_profiles ON session_profiles.id = crawl_sessions.session_profile_id
      LEFT JOIN task_presets ON task_presets.id = crawl_sessions.preset_id
      WHERE crawl_sessions.id = ?
        AND crawl_sessions.hidden_in_ui = 0
      LIMIT 1
    `)
    .get(crawlSessionId) as Record<string, unknown> | undefined

  return withEffectiveRunProfile(row ? parseCrawlSessionRow(row) : null)
}

export function listCrawlSessions(limit = 10) {
  const db = getDb()
  const rows = db
    .prepare(`
      SELECT
        crawl_sessions.*,
        sourcing_tasks.name AS sourcing_task_name,
        session_profiles.name AS session_profile_name,
        task_presets.name AS preset_name
      FROM crawl_sessions
      LEFT JOIN sourcing_tasks ON sourcing_tasks.id = crawl_sessions.sourcing_task_id
      LEFT JOIN session_profiles ON session_profiles.id = crawl_sessions.session_profile_id
      LEFT JOIN task_presets ON task_presets.id = crawl_sessions.preset_id
      WHERE crawl_sessions.hidden_in_ui = 0
      ORDER BY crawl_sessions.created_at DESC
      LIMIT ?
    `)
    .all(limit) as Record<string, unknown>[]

  return rows.map((row) => withEffectiveRunProfile(parseCrawlSessionRow(row))!)
}

export function cleanupHistoricalUiNoise(options?: { olderThanHours?: number }) {
  const db = getDb()
  const cutoff = new Date(Date.now() - (options?.olderThanHours ?? 24) * 60 * 60 * 1000).toISOString()

  const hiddenRuns = db.prepare(`
      UPDATE crawl_sessions
      SET hidden_in_ui = 1
      WHERE hidden_in_ui = 0
          AND (
            sourcing_task_id IS NULL
            OR (created_at < ? AND status <> 'running')
            OR COALESCE(last_error_text, '') LIKE '%13 values for 12 columns%'
            OR COALESCE(last_error_text, '') LIKE '%12 values for 13 columns%'
            OR COALESCE(last_error_text, '') LIKE '%could not attach to its remote debugging port in time%'
            OR (
              created_at < ?
              AND status = 'completed'
              AND collected_count = 0
              AND approved_count = 0
              AND seen_total_count = 0
            )
            OR (
              created_at < ?
              AND status IN ('active', 'awaiting_manual_login', 'paused')
              AND collected_count = 0
              AND approved_count = 0
              AND COALESCE(last_error_text, '') = ''
            )
          )
      `).run(cutoff, cutoff, cutoff)

  const hiddenTasks = db.prepare(`
      UPDATE sourcing_tasks
      SET hidden_in_ui = 1
      WHERE hidden_in_ui = 0
          AND (
            (created_at < ? AND status <> 'active')
            OR (
              created_at < ?
              AND collected_count = 0
              AND approved_count = 0
              AND progress_note = 'Sourcing task created and waiting for the first crawl run.'
            )
            OR COALESCE(progress_note, '') LIKE '%13 values for 12 columns%'
            OR COALESCE(progress_note, '') LIKE '%12 values for 13 columns%'
            OR COALESCE(progress_note, '') LIKE '%could not attach to its remote debugging port in time%'
            OR (
              created_at < ?
              AND collected_count = 0
              AND approved_count = 0
              AND status = 'active'
              AND (
                COALESCE(progress_note, '') LIKE 'Waiting for a reusable TikTok session%'
                OR COALESCE(progress_note, '') LIKE 'Waiting for manual login%'
              )
            )
          )
      `).run(cutoff, cutoff, cutoff)

  return {
    hiddenRuns: Number(hiddenRuns.changes ?? 0),
    hiddenTasks: Number(hiddenTasks.changes ?? 0),
    cutoff,
  }
}

export function setSourcingTaskUiVisibility(input: { sourcingTaskId: string; hiddenInUi: boolean }) {
  const db = getDb()
  const hiddenFlag = input.hiddenInUi ? 1 : 0

  db.prepare('UPDATE sourcing_tasks SET hidden_in_ui = ? WHERE id = ?').run(hiddenFlag, input.sourcingTaskId)
  db.prepare('UPDATE crawl_sessions SET hidden_in_ui = ? WHERE sourcing_task_id = ?').run(
    hiddenFlag,
    input.sourcingTaskId,
  )
}
export function appendCrawlSessionEvent(
  crawlSessionId: string,
  eventType: string,
  message: string,
  eventData?: CrawlSessionEventData | null,
) {
  const db = getDb()
  db.prepare(`
      INSERT INTO crawl_session_events (id, crawl_session_id, event_type, message, event_data_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(randomUUID(), crawlSessionId, eventType, message, serializeEventData(eventData), nowIso())
}

export function listCrawlSessionEvents(crawlSessionId: string, limit = 12) {
  const db = getDb()
  const rows = db
    .prepare(
      'SELECT * FROM crawl_session_events WHERE crawl_session_id = ? ORDER BY created_at DESC LIMIT ?',
    )
    .all(crawlSessionId, limit) as Record<string, unknown>[]

  return rows.map(parseEventRow)
}

export function listCrawlSessionRecentEventsChronological(crawlSessionId: string, limit = 40) {
  return listCrawlSessionEvents(crawlSessionId, limit).slice().reverse()
}

export function listCrawlSessionEventsChronological(crawlSessionId: string) {
  const db = getDb()
  const rows = db
    .prepare('SELECT * FROM crawl_session_events WHERE crawl_session_id = ? ORDER BY created_at ASC, id ASC')
    .all(crawlSessionId) as Record<string, unknown>[]

  return rows.map(parseEventRow)
}

function buildFocusedRunEvidenceSelection(
  crawlSessionId: string,
  events: CrawlSessionEvent[],
): FocusedRunEvidenceSelection {
  const latestEvent = events.at(-1) ?? null

  if (!latestEvent) {
    return {
      crawlSessionId,
      status: 'no_data',
      selectionReason: 'No crawl events exist for this run yet.',
      anchor: null,
      frameCaptures: [],
      pageContextCapture: null,
      aiAnalysis: null,
      candidate: null,
    }
  }

  const latestAuditableEvent = [...events].reverse().find((event) => getPerVideoAuditKey(event)) ?? null
  const latestAuditableKey = latestAuditableEvent ? getPerVideoAuditKey(latestAuditableEvent) : null

  if (!latestAuditableEvent || !latestAuditableKey) {
    return {
      crawlSessionId,
      status: 'no_data',
      selectionReason: 'No auditable platformVideoId/candidateId/snapshotId event exists within the focused run.',
      anchor: null,
      frameCaptures: [],
      pageContextCapture: null,
      aiAnalysis: null,
      candidate: null,
    }
  }

  const anchor = {
    eventType: latestAuditableEvent.eventType,
    createdAt: latestAuditableEvent.createdAt,
    platformVideoId: latestAuditableKey.platformVideoId,
    candidateId: latestAuditableKey.candidateId,
    snapshotId: latestAuditableKey.snapshotId,
  }

  const auditRecords = auditPerVideoEventSequence(events)
  const currentRecord = auditRecords.find((record) => record.snapshotId === latestAuditableKey.snapshotId) ?? null

  if (currentRecord?.supersededByLaterAdvance) {
    return {
      crawlSessionId,
      status: 'empty_payload',
      selectionReason: `Snapshot ${latestAuditableKey.snapshotId} was superseded by a later successful retry and is no longer the current evidence focus.`,
      anchor,
      frameCaptures: [],
      pageContextCapture: null,
      aiAnalysis: null,
      candidate: null,
    }
  }

  const frameCaptures = listFrameCapturesBySnapshotId(latestAuditableKey.snapshotId)
  const pageContextCapture = getPageContextCaptureBySnapshotId(latestAuditableKey.snapshotId)
  const aiAnalysis = getLatestAiAnalysisBySnapshotId(latestAuditableKey.snapshotId)
  const candidate = getCandidateWorkflowStateByCandidateId(latestAuditableKey.candidateId)
  const hasEvidencePayload =
    frameCaptures.length > 0 || pageContextCapture !== null || aiAnalysis !== null || candidate !== null
  const hasMissingImage =
    frameCaptures.some((frame) => frame.imagePath && !existsSync(frame.imagePath)) ||
    Boolean(pageContextCapture?.imagePath && !existsSync(pageContextCapture.imagePath))

  if (!hasEvidencePayload) {
    return {
      crawlSessionId,
      status: 'empty_payload',
      selectionReason: `Selected latest auditable event within the focused run, but snapshot ${latestAuditableKey.snapshotId} has no evidence rows yet.`,
      anchor,
      frameCaptures,
      pageContextCapture,
      aiAnalysis,
      candidate,
    }
  }

  if (hasMissingImage) {
    return {
      crawlSessionId,
      status: 'image_missing',
      selectionReason: `Selected latest auditable event within the focused run, but at least one screenshot file for snapshot ${latestAuditableKey.snapshotId} is missing or unreadable.`,
      anchor,
      frameCaptures,
      pageContextCapture,
      aiAnalysis,
      candidate,
    }
  }

  if (aiAnalysis?.analysisStatus === 'failed') {
    return {
      crawlSessionId,
      status: 'analysis_failed',
      selectionReason: `Selected latest auditable event within the focused run, but AI analysis for snapshot ${latestAuditableKey.snapshotId} failed.`,
      anchor,
      frameCaptures,
      pageContextCapture,
      aiAnalysis,
      candidate,
    }
  }

  return {
    crawlSessionId,
    status: 'ready',
    selectionReason: 'Selected latest auditable event within the focused run.',
    anchor,
    frameCaptures,
    pageContextCapture,
    aiAnalysis,
    candidate,
  }
}

export function getFocusedRunEvidenceSelection(crawlSessionId: string): FocusedRunEvidenceSelection {
  return buildFocusedRunEvidenceSelection(crawlSessionId, listCrawlSessionEventsChronological(crawlSessionId))
}

export function listCrawlSessionEventCounts(crawlSessionId: string): CrawlSessionEventCount[] {
  const db = getDb()
  const rows = db
    .prepare(
      `
        SELECT
          event_type,
          COUNT(*) AS count,
          MAX(created_at) AS latest_created_at,
          (
            SELECT latest.message
            FROM crawl_session_events AS latest
            WHERE latest.crawl_session_id = event_counts.crawl_session_id
              AND latest.event_type = event_counts.event_type
            ORDER BY latest.created_at DESC, latest.id DESC
            LIMIT 1
          ) AS latest_message
        FROM crawl_session_events AS event_counts
        WHERE crawl_session_id = ?
        GROUP BY crawl_session_id, event_type
        ORDER BY event_type ASC
      `,
    )
    .all(crawlSessionId) as Array<Record<string, unknown>>

  return rows.map((row) => ({
    eventType: String(row.event_type),
    count: Number(row.count ?? 0),
    latestMessage: row.latest_message ? String(row.latest_message) : null,
    latestCreatedAt: row.latest_created_at ? String(row.latest_created_at) : null,
  }))
}

export function updateCrawlSessionStatus(
  crawlSessionId: string,
  status: CrawlSessionStatus,
  options?: {
    progressNote?: string | null
    lastErrorText?: string | null
    finished?: boolean
  },
) {
  const db = getDb()
  const finishedAt = options?.finished ? nowIso() : null

  db.prepare(`
      UPDATE crawl_sessions
      SET
        status = ?,
        progress_note = COALESCE(?, progress_note),
        last_error_text = ?,
        finished_at = COALESCE(?, finished_at)
      WHERE id = ?
    `)
    .run(
      status,
      options?.progressNote ?? null,
      options?.lastErrorText ?? null,
      finishedAt,
      crawlSessionId,
    )
}

function listSnapshotsForVideo(videoId: string) {
  const db = getDb()
  const rows = db
    .prepare(
      'SELECT * FROM video_snapshots WHERE video_id = ? ORDER BY snapshot_timestamp DESC LIMIT 2',
    )
    .all(videoId) as Record<string, unknown>[]

  return rows.map(parseSnapshotRow)
}

export function getVideoRefreshTarget(videoId: string) {
  const db = getDb()
  const row = db
    .prepare(`
      SELECT
        videos.id,
        videos.platform_video_id,
        videos.url,
        (
          SELECT video_snapshots.url
          FROM video_snapshots
          WHERE video_snapshots.video_id = videos.id
          ORDER BY video_snapshots.snapshot_timestamp DESC
          LIMIT 1
        ) AS latest_snapshot_url
      FROM videos
      WHERE videos.id = ?
      LIMIT 1
    `)
    .get(videoId) as
    | {
        id: string
        platform_video_id: string
        url: string | null
        latest_snapshot_url: string | null
      }
    | undefined

  if (!row) {
    return null
  }

  return {
    videoId: String(row.id),
    platformVideoId: String(row.platform_video_id),
    videoUrl: row.url ? String(row.url) : null,
    latestSnapshotUrl: row.latest_snapshot_url ? String(row.latest_snapshot_url) : null,
    sourceUrl: firstNonEmpty(row.latest_snapshot_url, row.url),
  }
}

export function createMetricRefreshSnapshot(input: {
  videoId: string
  url: string | null
  likeCount: number | null
  commentCount: number | null
  favoriteCount: number | null
  accessState: VideoAccessState
  statusReason: string | null
  snapshotTimestamp?: string | null
}) {
  const db = getDb()
  const snapshotId = randomUUID()
  const now = nowIso()
  const snapshotTimestamp = input.snapshotTimestamp ?? now
  const resolvedUrl = firstNonEmpty(input.url)

  db.exec('BEGIN IMMEDIATE TRANSACTION')

  try {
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
      `)
      .run(
        snapshotId,
        input.videoId,
        null,
        snapshotTimestamp,
        null,
        input.likeCount,
        input.commentCount,
        input.favoriteCount,
        null,
        input.accessState,
        input.statusReason,
        resolvedUrl,
      )

    db.prepare(`
        UPDATE videos
        SET
          url = COALESCE(?, url),
          last_seen_at = ?,
          last_access_state = ?,
          updated_at = ?
        WHERE id = ?
      `)
      .run(resolvedUrl, snapshotTimestamp, input.accessState, now, input.videoId)

    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback failures and surface the original write error.
    }

    throw error
  }

  const row = db.prepare('SELECT * FROM video_snapshots WHERE id = ? LIMIT 1').get(snapshotId) as
    | Record<string, unknown>
    | undefined

  if (!row) {
    throw new Error(`Metric refresh snapshot ${snapshotId} disappeared after insert.`)
  }

  const snapshot = parseSnapshotRow(row)
  return {
    snapshotId: snapshot.id,
    snapshotTimestamp: snapshot.snapshotTimestamp,
    snapshot,
  }
}

export function findBusyCrawlSessionForSession(sessionProfileId: string) {
  const db = getDb()
  const row = db
    .prepare(`
      SELECT *
      FROM crawl_sessions
      WHERE session_profile_id = ?
        AND status IN ('queued', 'launching_browser', 'running', 'awaiting_manual_login', 'awaiting_manual_capture')
      ORDER BY created_at DESC
      LIMIT 1
    `)
    .get(sessionProfileId) as Record<string, unknown> | undefined

  return row ? parseCrawlSessionRow(row) : null
}

function listTagsForVideo(videoId: string) {
  const db = getDb()
  const rows = db
    .prepare('SELECT * FROM manual_tags WHERE video_id = ? ORDER BY created_at DESC')
    .all(videoId) as Array<Record<string, unknown>>

  return {
    evidence: rows
      .filter((row) => String(row.tag_group) === 'evidence')
      .map((row) => String(row.tag_name)),
    manual: rows
      .filter((row) => String(row.tag_group) === 'manual')
      .map((row) => String(row.tag_name)),
    system: rows
      .filter((row) => String(row.tag_group) === 'system')
      .map((row) => String(row.tag_name)),
  }
}

function listFrameTextsForVideo(videoId: string) {
  const db = getDb()
  const rows = db
    .prepare(
      "SELECT frame_index, overlay_text FROM frame_captures WHERE video_id = ? AND capture_scope = 'video_frame' ORDER BY created_at DESC, frame_index ASC LIMIT 3",
    )
    .all(videoId) as Array<Record<string, unknown>>

  return rows.map((row) => `Frame ${Number(row.frame_index) + 1}: ${String(row.overlay_text)}`)
}

function listFrameCapturesForVideo(videoId: string) {
  const db = getDb()
  const rows = db
    .prepare(
      "SELECT frame_index, requested_second, image_path, capture_status, overlay_text, capture_scope, capture_method, capture_failure_reason FROM frame_captures WHERE video_id = ? AND capture_scope = 'video_frame' ORDER BY created_at DESC, frame_index ASC LIMIT 3",
    )
    .all(videoId) as Array<Record<string, unknown>>

  return rows.map((row) => parseReviewFrameCaptureRow(row, 'video_frame'))
}

export function listFrameCapturesBySnapshotId(snapshotId: string) {
  const db = getDb()
  const rows = db
    .prepare(
      "SELECT frame_index, requested_second, image_path, capture_status, overlay_text, capture_scope, capture_method, capture_failure_reason FROM frame_captures WHERE snapshot_id = ? AND capture_scope = 'video_frame' ORDER BY created_at DESC, frame_index ASC",
    )
    .all(snapshotId) as Array<Record<string, unknown>>

  return rows.map((row) => parseReviewFrameCaptureRow(row, 'video_frame'))
}

function getLatestPageContextCaptureForVideo(videoId: string) {
  const db = getDb()
  const row = db
    .prepare(
      "SELECT frame_index, requested_second, image_path, capture_status, overlay_text, capture_scope, capture_method, capture_failure_reason FROM frame_captures WHERE video_id = ? AND capture_scope = 'page_context' ORDER BY created_at DESC LIMIT 1",
    )
    .get(videoId) as Record<string, unknown> | undefined

  if (!row) {
    return null
  }

  return parseReviewFrameCaptureRow(row, 'page_context')
}

export function getPageContextCaptureBySnapshotId(snapshotId: string) {
  const db = getDb()
  const row = db
    .prepare(
      "SELECT frame_index, requested_second, image_path, capture_status, overlay_text, capture_scope, capture_method, capture_failure_reason FROM frame_captures WHERE snapshot_id = ? AND capture_scope = 'page_context' ORDER BY created_at DESC LIMIT 1",
    )
    .get(snapshotId) as Record<string, unknown> | undefined

  if (!row) {
    return null
  }

  return parseReviewFrameCaptureRow(row, 'page_context')
}

function getLatestKeywordContextForVideo(videoId: string) {
  const db = getDb()
  const row = db
    .prepare('SELECT keyword FROM video_keyword_hits WHERE video_id = ? ORDER BY hit_timestamp DESC LIMIT 1')
    .get(videoId) as Record<string, unknown> | undefined

  return row?.keyword ? String(row.keyword) : null
}

function getLatestAiAnalysisForVideo(videoId: string) {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM ai_analyses WHERE video_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(videoId) as Record<string, unknown> | undefined

  return withEffectiveAiAnalysisProfile(row ? parseAiAnalysisRow(row) : null)
}

export function getLatestAiAnalysisBySnapshotId(snapshotId: string) {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM ai_analyses WHERE snapshot_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(snapshotId) as Record<string, unknown> | undefined

  return withEffectiveAiAnalysisProfile(row ? parseAiAnalysisRow(row) : null)
}

function getLatestAnalysisEvaluationForVideo(videoId: string) {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM analysis_evaluations WHERE video_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(videoId) as Record<string, unknown> | undefined

  return row ? parseEvaluationRow(row) : null
}

function getTaskCandidateById(candidateId: string) {
  const db = getDb()
  const row = db.prepare('SELECT * FROM task_candidates WHERE id = ? LIMIT 1').get(candidateId) as
    | Record<string, unknown>
    | undefined

  return row ? parseTaskCandidateRow(row) : null
}

export function getCandidateWorkflowStateByCandidateId(candidateId: string) {
  return getTaskCandidateById(candidateId)
}

function getTaskCandidateForSourcingTaskVideo(sourcingTaskId: string, videoId: string) {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM task_candidates WHERE sourcing_task_id = ? AND video_id = ? LIMIT 1')
    .get(sourcingTaskId, videoId) as Record<string, unknown> | undefined

  return row ? parseTaskCandidateRow(row) : null
}

function getLatestTaskCandidateForVideo(videoId: string) {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM task_candidates WHERE video_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(videoId) as Record<string, unknown> | undefined

  return row ? parseTaskCandidateRow(row) : null
}

function buildEvidenceTags(manualEvidenceTags: string[], latestAiAnalysis: AiAnalysisRecord | null) {
  const aiTags = [...(latestAiAnalysis?.matchedTerms ?? [])]

  if (latestAiAnalysis?.isAiGenerated) {
    aiTags.push('ai_generated')
  }

  return Array.from(new Set([...manualEvidenceTags, ...aiTags]))
}

export function listReviewVideos(limit = 12): ReviewVideoRow[] {
  const db = getDb()
  const rows = db
    .prepare('SELECT * FROM videos ORDER BY last_seen_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[]

  return rows.map((row) => {
    const video = parseVideoRow(row)
    const [latestSnapshot, previousSnapshot] = listSnapshotsForVideo(video.id)
    const tags = listTagsForVideo(video.id)
    const latestAiAnalysis = getLatestAiAnalysisForVideo(video.id)
    const latestEvaluation = getLatestAnalysisEvaluationForVideo(video.id)
    const latestTaskCandidate = getLatestTaskCandidateForVideo(video.id)

    return {
      ...video,
      latestSnapshot: latestSnapshot ?? null,
      previousSnapshot: previousSnapshot ?? null,
      evidenceTags: buildEvidenceTags(tags.evidence, latestAiAnalysis),
      manualTags: tags.manual,
      systemTags: tags.system,
      latestFrameTexts: listFrameTextsForVideo(video.id),
      latestFrameCaptures: listFrameCapturesForVideo(video.id),
      latestPageContextCapture: getLatestPageContextCaptureForVideo(video.id),
      latestAiAnalysis,
      latestEvaluation,
      latestTaskCandidate,
    }
  })
}

export function getDashboardSummary(): DashboardSummary {
  const db = getDb()
  const totalSessions = db.prepare('SELECT COUNT(*) AS total FROM session_profiles WHERE COALESCE(hidden_in_ui, 0) = 0').get() as {
    total: number
  }
  const totalPresets = db.prepare('SELECT COUNT(*) AS total FROM task_presets WHERE COALESCE(hidden_in_ui, 0) = 0').get() as {
    total: number
  }
  const totalVideos = db.prepare('SELECT COUNT(*) AS total FROM videos').get() as { total: number }
  const totalSnapshots = db.prepare('SELECT COUNT(*) AS total FROM video_snapshots').get() as {
    total: number
  }
  const totalMonitoredAccounts = db
    .prepare('SELECT COUNT(*) AS total FROM monitored_accounts')
    .get() as { total: number }
  const totalCrawlSessions = db
    .prepare('SELECT COUNT(*) AS total FROM crawl_sessions WHERE hidden_in_ui = 0')
    .get() as {
    total: number
  }
  const totalSourcingTasks = db
    .prepare('SELECT COUNT(*) AS total FROM sourcing_tasks WHERE hidden_in_ui = 0')
    .get() as {
    total: number
  }

  return {
    totalSessions: totalSessions.total,
    totalPresets: totalPresets.total,
    totalVideos: totalVideos.total,
    totalSnapshots: totalSnapshots.total,
    totalMonitoredAccounts: totalMonitoredAccounts.total,
    totalCrawlSessions: totalCrawlSessions.total,
    totalSourcingTasks: totalSourcingTasks.total,
  }
}

export function getDashboardData(): DashboardData {
  return {
    summary: getDashboardSummary(),
    activeSession: getActiveSessionProfile(),
    presets: listTaskPresets().slice(0, 4),
    monitoredAccounts: listMonitoredAccounts().slice(0, 5),
    crawlSessions: listCrawlSessions(5),
    videos: listReviewVideos(8),
    sourcingTasks: listSourcingTasks(5),
  }
}

export function getReviewInsights(limit = 12) {
  return listReviewVideos(limit).map((video) => ({
    ...video,
    growth: computeGrowthMetrics(video.previousSnapshot, video.latestSnapshot),
  }))
}

export interface RecordVideoEncounterInput {
  crawlSessionId: string
  keyword: string
  sourceType: string
  platformVideoId: string
  url: string
  authorHandle: string | null
  authorAccountId: string | null
  caption: string | null
  durationSeconds: number | null
  publishTimestamp: string | null
  viewCount: number | null
  likeCount: number | null
  commentCount: number | null
  favoriteCount: number | null
  shareCount: number | null
  accessState: VideoAccessState
  statusReason: string | null
}

export interface RecordVideoEncounterResult {
  videoId: string
  candidateId: string
  snapshotId: string
  platformVideoId: string
  wasCreated: boolean
  wasNewTaskCandidate: boolean
  skippedByDuration: boolean
  accessState: VideoAccessState
  candidateWorkflowState: CandidateWorkflowState
  crawlSession: CrawlSession
  sourcingTask: SourcingTask
}

function determineInitialCandidateState(input: {
  accessState: VideoAccessState
  skippedByDuration: boolean
}): CandidateWorkflowState {
  if (input.skippedByDuration || input.accessState !== 'active') {
    return 'triaged_out'
  }

  return 'queued'
}

function getVideoByPlatformVideoId(platformVideoId: string) {
  const db = getDb()
  const row = db
    .prepare('SELECT * FROM videos WHERE platform_video_id = ? LIMIT 1')
    .get(platformVideoId) as Record<string, unknown> | undefined

  return row ? parseVideoRow(row) : null
}

export function recordVideoEncounter(input: RecordVideoEncounterInput): RecordVideoEncounterResult {
  const db = getDb()
  const crawlSession = getCrawlSessionById(input.crawlSessionId)

  if (!crawlSession) {
    throw new Error(`Crawl session not found for ${input.crawlSessionId}.`)
  }

  if (!crawlSession.sourcingTaskId) {
    throw new Error(`Crawl session ${input.crawlSessionId} is missing a sourcing task.`)
  }

  const now = nowIso()
  const skippedByDuration =
    input.durationSeconds != null && input.durationSeconds > crawlSession.maxDurationSeconds
  const effectiveAccessState: VideoAccessState = skippedByDuration ? 'skipped_by_duration' : input.accessState
  const effectiveStatusReason = skippedByDuration
    ? `Duration ${input.durationSeconds}s exceeds max ${crawlSession.maxDurationSeconds}s.`
    : input.statusReason
  const inaccessibleIncrement =
    effectiveAccessState !== 'active' && effectiveAccessState !== 'skipped_by_duration' ? 1 : 0

  db.exec('BEGIN IMMEDIATE TRANSACTION')

  try {
    const existingVideo = getVideoByPlatformVideoId(input.platformVideoId)
    const videoId = existingVideo?.id ?? randomUUID()
    const snapshotId = randomUUID()

    if (!existingVideo) {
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
        `)
        .run(
          videoId,
          input.platformVideoId,
          input.url,
          input.authorAccountId,
          input.authorHandle,
          input.caption,
          input.durationSeconds,
          input.publishTimestamp,
          now,
          now,
          effectiveAccessState,
          now,
          now,
        )
    } else {
      db.prepare(`
          UPDATE videos
          SET
            url = ?,
            author_account_id = COALESCE(?, author_account_id),
            author_handle = COALESCE(?, author_handle),
            caption = COALESCE(?, caption),
            duration_seconds = COALESCE(?, duration_seconds),
            publish_timestamp = COALESCE(?, publish_timestamp),
            last_seen_at = ?,
            last_access_state = ?,
            updated_at = ?
          WHERE id = ?
        `)
        .run(
          input.url,
          input.authorAccountId,
          input.authorHandle,
          input.caption,
          input.durationSeconds,
          input.publishTimestamp,
          now,
          effectiveAccessState,
          now,
          existingVideo.id,
        )
    }

    db.prepare(`
        INSERT INTO video_keyword_hits (
          id,
          video_id,
          keyword,
          crawl_session_id,
          source_type,
          seed_video_id,
          hit_timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(randomUUID(), videoId, input.keyword, input.crawlSessionId, input.sourceType, null, now)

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
      `)
      .run(
        snapshotId,
        videoId,
        input.crawlSessionId,
        now,
        input.viewCount,
        input.likeCount,
        input.commentCount,
        input.favoriteCount,
        input.shareCount,
        effectiveAccessState,
        effectiveStatusReason,
        input.url,
      )

    const existingTaskCandidate = getTaskCandidateForSourcingTaskVideo(crawlSession.sourcingTaskId, videoId)
    const candidateId = existingTaskCandidate?.id ?? randomUUID()
    const candidateWorkflowState = existingTaskCandidate?.workflowState ?? determineInitialCandidateState({
      accessState: effectiveAccessState,
      skippedByDuration,
    })

    if (!existingTaskCandidate) {
      db.prepare(`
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
        `)
        .run(
          candidateId,
          crawlSession.sourcingTaskId,
          videoId,
          input.crawlSessionId,
          snapshotId,
          candidateWorkflowState,
          effectiveStatusReason,
          now,
          now,
          now,
        )
    } else {
      db.prepare(`
          UPDATE task_candidates
          SET
            latest_crawl_session_id = ?,
            last_snapshot_id = ?,
            last_seen_at = ?,
            updated_at = ?
          WHERE id = ?
        `)
        .run(input.crawlSessionId, snapshotId, now, now, existingTaskCandidate.id)
    }

    db.prepare(`
        UPDATE crawl_sessions
        SET
          seen_total_count = seen_total_count + 1,
          collected_count = collected_count + ?,
          approved_count = ?,
          discovered_unique_count = discovered_unique_count + ?,
          duplicates_count = duplicates_count + ?,
          skipped_duration_count = skipped_duration_count + ?,
          inaccessible_count = inaccessible_count + ?
        WHERE id = ?
      `)
      .run(
        existingTaskCandidate ? 0 : 1,
        crawlSession.approvedCount,
        existingTaskCandidate ? 0 : 1,
        existingTaskCandidate ? 1 : 0,
        skippedByDuration ? 1 : 0,
        inaccessibleIncrement,
        input.crawlSessionId,
      )

    db.exec('COMMIT')

    recountSourcingTask(crawlSession.sourcingTaskId)
    syncRunCountsFromTask(input.crawlSessionId, crawlSession.sourcingTaskId)

    const refreshedCrawlSession = getCrawlSessionById(input.crawlSessionId)
    const sourcingTask = getSourcingTaskById(crawlSession.sourcingTaskId)
    if (!refreshedCrawlSession || !sourcingTask) {
      throw new Error(`Workflow records disappeared after recording ${input.platformVideoId}.`)
    }

    return {
      videoId,
      candidateId,
      snapshotId,
      platformVideoId: input.platformVideoId,
      wasCreated: !existingVideo,
      wasNewTaskCandidate: !existingTaskCandidate,
      skippedByDuration,
      accessState: effectiveAccessState,
      candidateWorkflowState,
      crawlSession: refreshedCrawlSession,
      sourcingTask,
    }
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // ignore rollback failures so the original error can surface
    }

    throw error
  }
}

export interface SaveAnalysisEvaluationInput {
  candidateId?: string | null
  videoId: string
  evaluationStatus: AnalysisEvaluationRecord['evaluationStatus']
  reviewerNote: string | null
}

function mapEvaluationToWorkflowState(
  evaluationStatus: AnalysisEvaluationRecord['evaluationStatus'],
): CandidateWorkflowState {
  if (evaluationStatus === 'accepted') {
    return 'approved'
  }

  if (evaluationStatus === 'rejected') {
    return 'rejected'
  }

  return 'ready_for_review'
}

export function saveAiAnalysis(input: {
  videoId: string
  snapshotId: string | null
  providerMode: AiAnalysisRecord['providerMode']
  providerLabel: string | null
  analysisStatus: AiAnalysisRecord['analysisStatus']
  analysisProfileId?: string | null
  analysisProfileName?: string | null
  analysisProfileSnapshotJson?: string | null
  isRealPerson: boolean | null
  isRealisticStyle: boolean | null
  sceneSummary: string | null
  visibleActions: string[]
  containsProduct: boolean | null
  containsBaby: boolean | null
  containsTextOverlay: boolean | null
  isAiGenerated: boolean | null
  matchedTerms: string[]
  evidenceSources: string[]
  rawResultJson: string | null
  failureReason: string | null
}) {
  const db = getDb()
  const now = nowIso()

  db.prepare(`
      INSERT INTO ai_analyses (
        id,
        video_id,
        snapshot_id,
        provider_mode,
        provider_label,
        analysis_status,
        analysis_profile_id,
        analysis_profile_name,
        analysis_profile_snapshot_json,
        is_real_person,
        is_realistic_style,
        scene_summary,
        visible_actions_json,
        contains_product,
        contains_baby,
        contains_text_overlay,
        is_ai_generated,
        matched_terms_json,
        evidence_sources_json,
        raw_result_json,
        failure_reason,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      input.videoId,
      input.snapshotId,
      input.providerMode,
      input.providerLabel,
      input.analysisStatus,
      input.analysisProfileId ?? null,
      input.analysisProfileName ?? null,
      input.analysisProfileSnapshotJson ?? null,
      input.isRealPerson == null ? null : input.isRealPerson ? 1 : 0,
      input.isRealisticStyle == null ? null : input.isRealisticStyle ? 1 : 0,
      input.sceneSummary,
      JSON.stringify(input.visibleActions),
      input.containsProduct == null ? null : input.containsProduct ? 1 : 0,
      input.containsBaby == null ? null : input.containsBaby ? 1 : 0,
      input.containsTextOverlay == null ? null : input.containsTextOverlay ? 1 : 0,
      input.isAiGenerated == null ? null : input.isAiGenerated ? 1 : 0,
      JSON.stringify(input.matchedTerms),
      JSON.stringify(input.evidenceSources),
      input.rawResultJson,
      input.failureReason,
      now,
    )
}

export function saveAnalysisEvaluation(input: SaveAnalysisEvaluationInput) {
  const db = getDb()
  const latestAiAnalysis = getLatestAiAnalysisForVideo(input.videoId)
  const latestSnapshot = listSnapshotsForVideo(input.videoId)[0] ?? null
  const keywordContext = getLatestKeywordContextForVideo(input.videoId)
  const now = nowIso()
  const candidate = input.candidateId
    ? getTaskCandidateById(input.candidateId)
    : getLatestTaskCandidateForVideo(input.videoId)
  const evidenceSnapshotId =
    latestAiAnalysis?.snapshotId ?? candidate?.lastSnapshotId ?? latestSnapshot?.id ?? null

  db.prepare(`
      INSERT INTO analysis_evaluations (
        id,
        video_id,
        snapshot_id,
        ai_analysis_id,
        keyword_context,
        provider_mode,
        provider_label,
        evaluation_status,
        reviewer_note,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      randomUUID(),
      input.videoId,
      evidenceSnapshotId,
      latestAiAnalysis?.id ?? null,
      keywordContext,
      latestAiAnalysis?.providerMode ?? null,
      latestAiAnalysis?.providerLabel ?? null,
      input.evaluationStatus,
      input.reviewerNote,
      now,
    )

  if (!candidate) {
    return
  }

  const updatedCandidate = updateTaskCandidateWorkflowState({
    candidateId: candidate.id,
    workflowState: mapEvaluationToWorkflowState(input.evaluationStatus),
    stateReason:
      input.evaluationStatus === 'accepted'
        ? 'Candidate approved during manual review.'
        : input.evaluationStatus === 'rejected'
          ? 'Candidate rejected during manual review.'
          : 'Candidate kept in review after an uncertain manual decision.',
    lastSnapshotId: evidenceSnapshotId ?? candidate.lastSnapshotId,
    latestCrawlSessionId: candidate.latestCrawlSessionId,
  })

  if (!updatedCandidate) {
    return
  }

  const sourcingTask = getSourcingTaskById(updatedCandidate.sourcingTaskId)
  if (!sourcingTask) {
    return
  }

  if (sourcingTask.approvedCount >= sourcingTask.approvedCountTarget) {
    updateSourcingTaskStatus(sourcingTask.id, 'approval_target_reached', {
      progressNote: `Approval target reached with ${sourcingTask.approvedCount}/${sourcingTask.approvedCountTarget} approved candidates.`,
      finished: true,
    })
  }
}

export interface SaveFrameCaptureInput {
  videoId: string
  snapshotId: string | null
  captureScope: import('@/lib/types').FrameCaptureScope
  frameIndex: number
  requestedSecond: number
  imagePath: string | null
  captureStatus: import('@/lib/types').FrameCaptureStatus
  overlayText: string
  captureMethod: string | null
  captureFailureReason: string | null
}

export function saveFrameCaptures(videoId: string, snapshotId: string, frames: SaveFrameCaptureInput[]) {
  if (frames.length === 0) {
    return
  }

  const db = getDb()
  const now = nowIso()
  const insertStatement = db.prepare(`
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
    `)

  db.exec('BEGIN IMMEDIATE TRANSACTION')

  try {
    for (const frame of frames) {
      insertStatement.run(
        randomUUID(),
        videoId,
        snapshotId,
        frame.captureScope,
        frame.frameIndex,
        frame.requestedSecond,
        frame.imagePath,
        frame.captureStatus,
        frame.overlayText || 'none',
        frame.captureMethod,
        frame.captureFailureReason,
        now,
      )
    }

    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // ignore rollback failures so the original error can surface
    }

    throw error
  }
}














