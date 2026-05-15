import {
  continueSourcingTaskAction,
  createAnalysisProfileAction,
  createTaskPresetAction,
  hideAnalysisProfileAction,
  hideSourcingTaskAction,
  hideTaskPresetAction,
  launchSessionBrowserAction,
  refreshSessionLoginStateAction,
  startCrawlSessionAction,
  updateAnalysisProfileAction,
  updateTaskPresetAction,
} from '@/lib/actions'
import { TasksAutoRefresh } from '@/app/tasks/auto-refresh'
import { QuickAnalysisProfileHint } from '@/app/tasks/quick-analysis-profile-hint'
import { TasksWorkbenchShell } from '@/app/tasks/workbench-shell'
import { FrameLightboxGallery } from '@/components/frame-lightbox-gallery'
import { PendingSubmitButton } from '@/components/pending-submit-button'
import { StatusPill } from '@/components/status-pill'
import { buildFrameCaptureImageUrl } from '@/lib/frame-capture-url'
import { getDictionary, getStatusLabel } from '@/lib/i18n'
import { getCurrentLocale } from '@/lib/i18n.server'
import Link from 'next/link'
import {
  getActiveSessionProfile,
  getFocusedRunEvidenceSelection,
  listAnalysisProfiles,
  listCrawlSessionEventCounts,
  listCrawlSessionRecentEventsChronological,
  listCrawlSessions,
  listSessionProfiles,
  listSourcingTasks,
  listTaskPresets,
} from '@/lib/repository'
import { buildRunStatusSummary, buildRuntimeMilestones } from '@/lib/runtime/run-status-summary'
import {
  classifyPausedRunState,
  resolveTasksWorkbenchFocus,
  type WorkbenchRunSignals,
} from '@/lib/runtime/tasks-workbench'
import { TaskRunControlHelp } from '@/app/tasks/run-control-help'
import type { AiAnalysisRecord, CrawlSessionEvent, ReviewFrameCapture } from '@/lib/types'
import { localizeSessionName } from '@/lib/ui-labels'

export const dynamic = 'force-dynamic'

const ANALYSIS_PROFILE_MANAGER_LABELS = {
  'zh-CN': '管理判断依据',
  en: 'Manage analysis profiles',
} as const

const ANALYSIS_PROFILE_FIELD_NAMES = {
  promptInstructions: 'promptInstructions',
  jsonSchemaHint: 'jsonSchemaHint',
  acceptanceNotes: 'acceptanceNotes',
} as const

function normalizeQueryValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] ?? ''
  }

  return value ?? ''
}

function getBrowserEngineLabel(engine: 'chromium' | 'chrome' | 'msedge') {
  if (engine === 'chrome') {
    return 'Google Chrome'
  }

  if (engine === 'msedge') {
    return 'Microsoft Edge'
  }

  return 'Chromium'
}

function formatTimestamp(value: string, locale: 'zh-CN' | 'en') {
  return new Date(value).toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US')
}

function getSessionStateHint(locale: 'zh-CN' | 'en', state: string) {
  if (locale === 'zh-CN') {
    if (state === 'ready') {
      return '当前激活会话最近一次已验证可用，可以直接启动任务。'
    }
    if (state === 'login_required' || state === 'expired') {
      return '当前会话需要重新登录。系统会先重新打开浏览器，再允许启动任务。'
    }
    if (state === 'login_blocked') {
      return '当前会话被 TikTok 登录弹层挡住了，必须先人工清除弹层后才能继续运行。'
    }
    if (state === 'restricted') {
      return '当前激活会话疑似受限。建议先打开档案人工确认账号状态，再决定是否继续跑任务。'
    }
    if (state === 'rate_limited') {
      return '当前激活会话触发了 TikTok 的频率限制。先不要连续重试登录，建议稍等一段时间后再试。'
    }
    if (state === 'checking') {
      return '当前激活会话正在检测中，等待项目确认页面是否真正可运行。'
    }
    if (state === 'uncertain') {
      return '当前会话还不能确定是否可运行。建议先刷新状态，必要时重新打开项目会话。'
    }
    return '当前激活会话还没有明确的登录有效性记录。'
  }

  if (state === 'ready') {
    return 'The active session was recently verified as usable and can start a run.'
  }
  if (state === 'login_required' || state === 'expired') {
    return 'The active session needs re-login before a run can start.'
  }
  if (state === 'login_blocked') {
    return 'A TikTok login overlay is blocking this session. Clear it manually before running a task.'
  }
  if (state === 'restricted') {
    return 'The active session looks restricted. Open the profile and confirm the account manually before running a task.'
  }
  if (state === 'rate_limited') {
    return 'The active session is rate-limited right now. Wait before retrying.'
  }
  if (state === 'checking') {
    return 'The active session is still being checked.'
  }
  if (state === 'uncertain') {
    return 'The active session is open, but its TikTok state is still uncertain.'
  }
  return 'The active session does not have a confirmed login-validity record yet.'
}

function getTasksActionErrorNotice(code: string, locale: 'zh-CN' | 'en') {
  const notices: Record<string, { title: string; message: string }> =
    locale === 'zh-CN'
      ? {
          missing_session_id: {
            title: '没有选择会话档案。',
            message: '请选择一个会话档案，再重新执行打开、刷新或启动操作。',
          },
          session_not_found: {
            title: '找不到这个会话档案。',
            message: '页面上的会话信息可能已经过期。请刷新页面后重新选择会话。',
          },
          missing_preset_name: {
            title: '预设名称不能为空。',
            message: '请输入预设名称后再保存。',
          },
          missing_preset_id: {
            title: '没有找到要操作的预设。',
            message: '请刷新页面后重新选择预设。',
          },
          preset_not_found: {
            title: '预设不存在或已不可用。',
            message: '请刷新页面后重新选择一个现有预设。',
          },
          missing_task_id: {
            title: '没有找到要操作的任务。',
            message: '请刷新任务页后重新选择任务。',
          },
          task_not_found: {
            title: '任务不存在或已隐藏。',
            message: '请返回任务列表，选择仍然可见的任务再操作。',
          },
          task_missing_session: {
            title: '这个任务没有绑定可用会话。',
            message: '请新建或选择一个有会话档案的任务后再继续。',
          },
          task_already_complete: {
            title: '这个任务已经完成。',
            message: '无需继续启动新的 continuation run。请在视频或评估页查看结果。',
          },
          continue_failed: {
            title: '继续任务失败。',
            message: '任务状态没有成功更新。请刷新任务页后重试。',
          },
          start_missing_session: {
            title: '没有选择启动会话。',
            message: '请选择一个可用会话档案，然后重新点击启动采集任务。',
          },
          start_missing_keyword: {
            title: '缺少采集关键词。',
            message: '请输入关键词，或选择一个带默认关键词的预设。',
          },
          missing_analysis_profile_name: {
            title: '判断依据名称不能为空。',
            message: '请输入判断依据名称后再保存。',
          },
          missing_analysis_profile_id: {
            title: '没有找到要操作的判断依据。',
            message: '请刷新页面后重新选择一个现有判断依据。',
          },
          analysis_profile_not_found: {
            title: '判断依据不存在或已不可用。',
            message: '请刷新页面后重新选择一个现有判断依据。',
          },
        }
      : {
          missing_session_id: {
            title: 'No session profile was selected.',
            message: 'Choose a session profile before opening, refreshing, or starting a run.',
          },
          session_not_found: {
            title: 'This session profile could not be found.',
            message: 'The page may be stale. Refresh and choose an existing session profile.',
          },
          missing_preset_name: {
            title: 'Preset name is required.',
            message: 'Enter a preset name before saving.',
          },
          missing_preset_id: {
            title: 'No preset was selected.',
            message: 'Refresh the page and choose an existing preset.',
          },
          preset_not_found: {
            title: 'The preset no longer exists.',
            message: 'Refresh the page and choose an existing preset.',
          },
          missing_task_id: {
            title: 'No task was selected.',
            message: 'Refresh the tasks page and choose a task again.',
          },
          task_not_found: {
            title: 'The task no longer exists or is hidden.',
            message: 'Return to the task list and choose a visible task.',
          },
          task_missing_session: {
            title: 'This task has no usable session.',
            message: 'Create or select a task that is bound to a session profile.',
          },
          task_already_complete: {
            title: 'This task is already complete.',
            message: 'No continuation run was started. Review the results on the videos or evaluations page.',
          },
          continue_failed: {
            title: 'The task could not be continued.',
            message: 'The task status was not updated. Refresh the tasks page and try again.',
          },
          start_missing_session: {
            title: 'No launch session was selected.',
            message: 'Choose a usable session profile, then start the crawl again.',
          },
          start_missing_keyword: {
            title: 'A crawl keyword is required.',
            message: 'Enter a keyword, or choose a preset with a default keyword.',
          },
          missing_analysis_profile_name: {
            title: 'Analysis profile name is required.',
            message: 'Enter an analysis profile name before saving.',
          },
          missing_analysis_profile_id: {
            title: 'No analysis profile was selected.',
            message: 'Refresh the page and choose an existing analysis profile.',
          },
          analysis_profile_not_found: {
            title: 'The analysis profile no longer exists.',
            message: 'Refresh the page and choose an existing analysis profile.',
          },
        }

  return notices[code] ?? null
}

function getHealthLabel(healthLevel: 'ok' | 'info' | 'warning' | 'danger', locale: 'zh-CN' | 'en') {
  const labels = {
    'zh-CN': {
      ok: '正常',
      info: '进行中',
      warning: '需关注',
      danger: '阻塞',
    },
    en: {
      ok: 'OK',
      info: 'Running',
      warning: 'Needs attention',
      danger: 'Blocked',
    },
  } as const

  return labels[locale][healthLevel]
}

function getStageLabel(stage: string, locale: 'zh-CN' | 'en') {
  const labels: Record<'zh-CN' | 'en', Record<string, string>> = {
    'zh-CN': {
      queued: '已排队',
      launching_browser: '正在启动浏览器',
      awaiting_manual_login: '等待人工登录',
      awaiting_manual_capture: '等待人工确认',
      running: '运行中',
      paused: '已暂停',
      browser_attached: '浏览器已接管',
      entering_playback: '正在进入播放页',
      playback_entered: '已进入播放页',
      waiting_for_video_stability: '等待视频稳定',
      video_stability_passed: '视频已稳定',
      candidate_recorded: '候选已记录',
      evidence_capture: '正在截图取证',
      ocr: '正在 OCR',
      analysis: '正在 AI 分析',
      candidate_state: '候选状态已落库',
      advance_requested: '准备切到下一条',
      collecting: '正在采集',
      enriching: '正在富化',
      completed: '已完成',
      blocked: '已阻塞',
      failed: '失败',
      unknown: '未知',
    },
    en: {
      queued: 'Queued',
      launching_browser: 'Launching browser',
      awaiting_manual_login: 'Awaiting manual login',
      awaiting_manual_capture: 'Awaiting manual confirmation',
      running: 'Running',
      paused: 'Paused',
      browser_attached: 'Browser attached',
      entering_playback: 'Entering playback',
      playback_entered: 'Playback entered',
      waiting_for_video_stability: 'Waiting for video stability',
      video_stability_passed: 'Video stable',
      candidate_recorded: 'Candidate recorded',
      evidence_capture: 'Capturing evidence',
      ocr: 'Running OCR',
      analysis: 'Running AI analysis',
      candidate_state: 'Candidate state updated',
      advance_requested: 'Advance requested',
      collecting: 'Collecting',
      enriching: 'Enriching',
      completed: 'Completed',
      blocked: 'Blocked',
      failed: 'Failed',
      unknown: 'Unknown',
    },
  }

  return labels[locale][stage] ?? stage
}

const structuredEventFields = [
  { key: 'platformVideoId', zh: '视频 ID', en: 'Video ID' },
  { key: 'candidateId', zh: '候选 ID', en: 'Candidate ID' },
  { key: 'snapshotId', zh: '快照 ID', en: 'Snapshot ID' },
  { key: 'workflowState', zh: '候选状态', en: 'Workflow state' },
  { key: 'ocrStatus', zh: 'OCR 状态', en: 'OCR status' },
  { key: 'analysisStatus', zh: 'AI 状态', en: 'AI status' },
  { key: 'sourcePhase', zh: '来源阶段', en: 'Source phase' },
] as const

function readEventDataString(
  eventData: Record<string, unknown> | null | undefined,
  key: string,
) {
  const value = eventData?.[key]
  if (typeof value === 'string' && value.trim()) {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return null
}

function getStructuredEventDetails(
  event: { eventData?: Record<string, unknown> | null } | null,
  locale: 'zh-CN' | 'en',
) {
  const details: Array<{ label: string; value: string }> = []
  if (!event) {
    return details
  }
  for (const field of structuredEventFields) {
    const value = readEventDataString(event.eventData, field.key)
    if (!value) {
      continue
    }
    details.push({
      label: locale === 'zh-CN' ? field.zh : field.en,
      value,
    })
  }
  return details
}

function buildRunSignals(events: CrawlSessionEvent[]): WorkbenchRunSignals {
  const latestEvent = events.at(-1) ?? null
  const latestAuditableEvent =
    [...events].reverse().find((event) => structuredEventFields.every((field) => {
      if (field.key === 'workflowState' || field.key === 'ocrStatus' || field.key === 'analysisStatus' || field.key === 'sourcePhase') {
        return true
      }
      return Boolean(readEventDataString(event.eventData, field.key))
    })) ?? null

  return {
    latestEventType: latestEvent?.eventType ?? null,
    latestAuditableEventType: latestAuditableEvent?.eventType ?? null,
    latestEventCreatedAt: latestEvent?.createdAt ?? null,
    latestAuditableEventCreatedAt: latestAuditableEvent?.createdAt ?? null,
    hasManualActionEvent: events.some((event) =>
      ['awaiting_manual_capture', 'awaiting_manual_login', 'candidate_retry_needed', 'evidence_gate_blocked'].includes(
        event.eventType,
      ),
    ),
    hasBlockingEvent: events.some((event) =>
      ['attach_failed', 'enrichment_session_lost', 'ownership_blocked', 'runBlocked', 'run_blocked'].includes(
        event.eventType,
      ),
    ),
  }
}

function getEvidenceStatusLabel(
  status: 'no_data' | 'empty_payload' | 'image_missing' | 'analysis_failed' | 'ready',
  locale: 'zh-CN' | 'en',
) {
  const labels = {
    'zh-CN': {
      no_data: '暂无当前视频证据',
      empty_payload: '证据记录为空',
      image_missing: '截图文件缺失/不可读取',
      analysis_failed: 'AI 分析失败',
      ready: '证据可用',
    },
    en: {
      no_data: 'No current video evidence',
      empty_payload: 'Evidence rows are empty',
      image_missing: 'Screenshot file missing or unreadable',
      analysis_failed: 'AI analysis failed',
      ready: 'Evidence ready',
    },
  } as const

  return labels[locale][status]
}

function summarizeAiDecision(aiAnalysis: AiAnalysisRecord | null) {
  if (!aiAnalysis?.rawResultJson) {
    return { decision: null, reason: null, parseError: false }
  }

  try {
    const parsed = JSON.parse(aiAnalysis.rawResultJson) as Record<string, unknown>
    const decision =
      typeof parsed.decision === 'string'
        ? parsed.decision
        : typeof parsed.workflowState === 'string'
          ? parsed.workflowState
          : null
    const reason =
      typeof parsed.reason === 'string'
        ? parsed.reason
        : typeof parsed.decisionReason === 'string'
          ? parsed.decisionReason
          : null
    return { decision, reason, parseError: false }
  } catch {
    return { decision: null, reason: aiAnalysis.rawResultJson, parseError: true }
  }
}

function summarizeEvidenceText(frameCaptures: ReviewFrameCapture[], pageContextCapture: ReviewFrameCapture | null) {
  const frameText = frameCaptures
    .map((frame) => frame.overlayText)
    .filter((value) => value && value !== 'none')
    .slice(0, 3)
  const pageText =
    pageContextCapture?.overlayText && pageContextCapture.overlayText !== 'none'
      ? [pageContextCapture.overlayText]
      : []
  return [...frameText, ...pageText]
}

function getProgressValue(current: number | null | undefined, total: number | null | undefined) {
  if (
    typeof current !== 'number' ||
    typeof total !== 'number' ||
    !Number.isFinite(current) ||
    !Number.isFinite(total) ||
    total <= 0
  ) {
    return 0
  }

  return Math.min(100, Math.max(0, Math.round((current / total) * 100)))
}

function summarizeLongText(value: string | null | undefined, maxLength = 160) {
  if (!value) {
    return null
  }

  const normalized = value.replace(/\s+/g, ' ').trim()
  if (normalized.length <= maxLength) {
    return normalized
  }

  return `${normalized.slice(0, maxLength - 1)}…`
}

function containsAiInvalidJsonSignal(values: Array<string | null | undefined>) {
  const text = values.filter(Boolean).join(' ')
  if (!text) {
    return false
  }

  return /(?:invalid|non[-\s]?json|parsable|parse|parsed|格式不合格).*json|json.*(?:invalid|non[-\s]?json|parsable|parse|parsed|格式不合格)/i.test(text)
}

type AiRecoveryReasonBucket = 'invalid_json' | 'provider_unavailable' | 'timeout' | 'analysis_failed'

function getAiRecoveryReasonBucket(input: {
  hasAiInvalidJsonPause: boolean
  issueCodes: string[]
  retryDiagnosticSourceValues: Array<string | null | undefined>
}): AiRecoveryReasonBucket {
  if (input.hasAiInvalidJsonPause || input.issueCodes.includes('ai_response_invalid')) {
    return 'invalid_json'
  }
  if (
    input.issueCodes.includes('ai_provider_unavailable') ||
    input.issueCodes.includes('analysis_failed_fetch_failed')
  ) {
    return 'provider_unavailable'
  }
  if (input.issueCodes.includes('ai_analysis_timeout')) {
    return 'timeout'
  }
  if (containsAiInvalidJsonSignal(input.retryDiagnosticSourceValues)) {
    return 'invalid_json'
  }
  return 'analysis_failed'
}

function getAiRecoveryCopy(bucket: AiRecoveryReasonBucket, locale: 'zh-CN' | 'en') {
  if (locale === 'zh-CN') {
    return {
      title: '当前任务已暂停',
      reason:
        bucket === 'invalid_json'
          ? 'AI 返回内容不是有效 JSON'
          : bucket === 'provider_unavailable'
            ? 'AI 服务不可用'
            : bucket === 'timeout'
              ? 'AI 分析超时'
              : 'AI 分析失败',
      explanation:
        '这不是视频播放卡住，也不是截图/OCR 卡住。当前 AI 服务没有返回系统可解析的结果，所以这条视频不能进入待复核。',
      nextSteps: [
        '回首页测试对应 AI 服务',
        '检查当前判断依据是否要求模型返回合法 JSON',
        '修复后点击继续/重试此任务',
      ],
      detailsLabel: '展开 raw error / 详细错误',
      probeLabel: '测试 AI 服务',
      retryLabel: '继续/重试此任务',
    }
  }

  return {
    title: 'This task is paused',
    reason:
      bucket === 'invalid_json'
        ? 'AI response is not valid JSON'
        : bucket === 'provider_unavailable'
          ? 'AI service unavailable'
          : bucket === 'timeout'
            ? 'AI analysis timed out'
            : 'AI analysis failed',
    explanation:
      'This is not a stuck video or blocked screenshot/OCR step. The AI service did not return a system-parseable result, so this video cannot move into review.',
    nextSteps: [
      'Test the matching AI service on the home page',
      'Check whether the current analysis profile still asks for valid JSON',
      'Retry this task after the issue is fixed',
    ],
    detailsLabel: 'Open raw error',
    probeLabel: 'Test AI service',
    retryLabel: 'Continue/retry this task',
  }
}

function getVideoPlaybackRecoveryCopy(locale: 'zh-CN' | 'en') {
  if (locale === 'zh-CN') {
    return {
      title: '视频播放未恢复',
      reason: '视频暂停或播放时间没有继续前进',
      explanation:
        '这不是 AI 返回 JSON 失败，也不是截图/OCR 卡住。系统已经先等待复采样，再尝试点击明确播放按钮和视频中心，但视频仍未恢复播放。',
      nextSteps: [
        '在采集浏览器里确认当前 TikTok 视频可以正常播放',
        '如果你已手动点播并看到视频继续播放，再点击继续此任务',
        '如果页面已经失效，再打开浏览器档案确认当前视频页',
      ],
      retryLabel: '我已恢复播放，继续此任务',
      detailsLabel: '展开视频播放恢复详情',
    }
  }

  return {
    title: 'Video playback was not recovered',
    reason: 'The video stayed paused or its playback time did not advance',
    explanation:
      'This is not an AI JSON failure and not an OCR/screenshot stall. The system waited, resampled, and tried the explicit play button plus video-center clicks, but playback still did not recover.',
    nextSteps: [
      'Confirm the current TikTok video can play in the collection browser',
      'If you manually restored playback, continue this task',
      'If the page is stale, reopen the browser profile and confirm the video page',
    ],
    retryLabel: 'I restored playback, continue this task',
    detailsLabel: 'Show video playback recovery details',
  }
}

export default async function TasksPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const locale = await getCurrentLocale()
  const copy = getDictionary(locale)
  const common = copy.common
  const taskCopy = copy.tasks
  const actionPendingLabel = locale === 'zh-CN' ? '处理中...' : 'Working...'
  const resolvedSearchParams = (await searchParams) ?? {}
  const presetSaved = normalizeQueryValue(resolvedSearchParams.presetSaved) === '1'
  const presetUpdated = normalizeQueryValue(resolvedSearchParams.presetUpdated) === '1'
  const presetName = normalizeQueryValue(resolvedSearchParams.presetName)
  const analysisProfileSaved = normalizeQueryValue(resolvedSearchParams.analysisProfileSaved) === '1'
  const analysisProfileUpdated = normalizeQueryValue(resolvedSearchParams.analysisProfileUpdated) === '1'
  const analysisProfileName = normalizeQueryValue(resolvedSearchParams.analysisProfileName)
  const taskHidden = normalizeQueryValue(resolvedSearchParams.taskHidden) === '1'
  const taskName = normalizeQueryValue(resolvedSearchParams.taskName)
  const runBlocked = normalizeQueryValue(resolvedSearchParams.runBlocked) === '1'
  const runStarted = normalizeQueryValue(resolvedSearchParams.runStarted) === '1'
  const actionError = normalizeQueryValue(resolvedSearchParams.actionError)
  const actionErrorNotice = getTasksActionErrorNotice(actionError, locale)
  const blockedSessionState = normalizeQueryValue(resolvedSearchParams.sessionState)
  const crawlSessionId = normalizeQueryValue(resolvedSearchParams.crawlSessionId)
  const presets = listTaskPresets()
  const analysisProfiles = listAnalysisProfiles()
  const defaultAnalysisProfileName =
    analysisProfiles.find((profile) => profile.isDefault)?.name ?? '默认真人素材判断 / Default Real-Footage Review'
  const quickPresetAnalysisProfiles = presets.map((preset) => ({
    presetId: preset.id,
    profileName: preset.analysisProfileName ?? defaultAnalysisProfileName,
  }))
  const sessions = listSessionProfiles()
  const activeSession = getActiveSessionProfile()
  const crawlSessions = listCrawlSessions(16)
  const sourcingTasks = listSourcingTasks(12)
  const activeRunStatuses = new Set([
    'queued',
    'launching_browser',
    'awaiting_manual_capture',
    'awaiting_manual_login',
    'running',
    'paused',
  ])
  const shouldAutoRefresh =
    runStarted || crawlSessions.some((session) => activeRunStatuses.has(session.status))

  const recentEventsByRunId = new Map(
    crawlSessions.map((session) => [
      session.id,
      listCrawlSessionRecentEventsChronological(session.id, 60),
    ]),
  )
  const runSignalsById = Object.fromEntries(
    crawlSessions.map((session) => [session.id, buildRunSignals(recentEventsByRunId.get(session.id) ?? [])]),
  )
  const focusResolution = resolveTasksWorkbenchFocus({
    requestedCrawlSessionId: crawlSessionId || null,
    visibleCrawlSessions: crawlSessions,
    visibleSourcingTasks: sourcingTasks,
    runSignalsById,
    nowIso: new Date().toISOString(),
  })
  const focusedCrawlSession =
    crawlSessions.find((session) => session.id === focusResolution.focusedCrawlSessionId) ?? null
  const focusedSourcingTask =
    sourcingTasks.find((task) => task.id === focusResolution.focusedSourcingTaskId) ??
    (focusedCrawlSession?.sourcingTaskId
      ? sourcingTasks.find((task) => task.id === focusedCrawlSession.sourcingTaskId) ?? null
      : null)
  const focusedRecentEvents = focusedCrawlSession ? recentEventsByRunId.get(focusedCrawlSession.id) ?? [] : []
  const focusedEventCounts = focusedCrawlSession ? listCrawlSessionEventCounts(focusedCrawlSession.id) : []
  const focusedMilestones = buildRuntimeMilestones(focusedEventCounts)
  const focusedSummary = focusedCrawlSession
    ? buildRunStatusSummary({
        crawlSession: focusedCrawlSession,
        sourcingTask: focusedSourcingTask,
        recentEvents: focusedRecentEvents,
        eventCounts: focusedEventCounts,
        milestones: focusedMilestones,
      })
    : null
  const evidenceSelection = focusedCrawlSession ? getFocusedRunEvidenceSelection(focusedCrawlSession.id) : null
  const evidenceAnchorDetails = evidenceSelection?.anchor
    ? [
        { label: 'eventType', value: evidenceSelection.anchor.eventType },
        { label: 'createdAt', value: evidenceSelection.anchor.createdAt },
        { label: 'platformVideoId', value: evidenceSelection.anchor.platformVideoId },
        { label: 'candidateId', value: evidenceSelection.anchor.candidateId },
        { label: 'snapshotId', value: evidenceSelection.anchor.snapshotId },
      ]
    : []
  const currentEventDetails = getStructuredEventDetails(focusedRecentEvents.at(-1) ?? null, locale)
  const evidenceTextSummary = evidenceSelection
    ? summarizeEvidenceText(evidenceSelection.frameCaptures, evidenceSelection.pageContextCapture)
    : []
  const aiSummary = summarizeAiDecision(evidenceSelection?.aiAnalysis ?? null)
  const canContinueFocusedLimitTask = focusedSourcingTask?.status === 'collected_limit_reached' &&
    focusedSourcingTask.approvedCount < focusedSourcingTask.approvedCountTarget
  const canRetryFocusedTask = focusedSourcingTask?.status === 'active' &&
    focusedSourcingTask.retryNeededCount > 0
  const continueTask = (canContinueFocusedLimitTask || canRetryFocusedTask) && focusedSourcingTask
    ? focusedSourcingTask
    : null
  const continueTaskLabel = canRetryFocusedTask
    ? locale === 'zh-CN'
      ? '继续/重试此任务'
      : 'Continue/retry this task'
    : taskCopy.continueTask
  const activeTaskProgress = focusedSourcingTask
    ? {
        approvedPercent: getProgressValue(focusedSourcingTask.approvedCount, focusedSourcingTask.approvedCountTarget),
        collectedPercent: getProgressValue(focusedSourcingTask.collectedCount, focusedSourcingTask.collectedCountLimit),
      }
    : null
  const activeRunProgress = focusedCrawlSession
    ? {
        collectedPercent: getProgressValue(focusedCrawlSession.collectedCount, focusedCrawlSession.collectedCountLimit),
      }
    : null
  const summarizedCurrentAction = summarizeLongText(focusedSummary?.currentAction, 96)
  const summarizedBlockingReason = summarizeLongText(focusedSummary?.blockingReason, 110)
  const summarizedWaitingReason = summarizeLongText(focusedSummary?.waitingReason, 110)
  const summarizedProgressNote = summarizeLongText(focusedCrawlSession?.progressNote, 120)
  const summarizedLastError = summarizeLongText(focusedCrawlSession?.lastErrorText, 120)
  const summarizedCandidateStateReason = summarizeLongText(evidenceSelection?.candidate?.stateReason, 110)
  const summarizedAiFailureReason = summarizeLongText(evidenceSelection?.aiAnalysis?.failureReason, 110)
  const summarizedAiReason = summarizeLongText(
    aiSummary.reason ?? evidenceSelection?.aiAnalysis?.failureReason,
    160,
  )
  const retryDiagnosticSourceValues = [
    focusedSummary?.blockingReason,
    focusedSummary?.waitingReason,
    focusedSummary?.currentAction,
    focusedCrawlSession?.progressNote,
    focusedCrawlSession?.lastErrorText,
    evidenceSelection?.candidate?.stateReason,
    evidenceSelection?.aiAnalysis?.failureReason,
    ...focusedRecentEvents.slice(-6).map((event) => event.message),
  ]
  const hasRetryEvidenceGateBlock =
    focusedCrawlSession?.status === 'paused' &&
    canRetryFocusedTask &&
    focusedMilestones.candidateRetryNeeded > 0 &&
    focusedMilestones.evidenceGateBlocked > 0
  const hasAiInvalidJsonPause = hasRetryEvidenceGateBlock && containsAiInvalidJsonSignal(retryDiagnosticSourceValues)
  const retryIssueCodes = focusedSummary?.issueFlags.map((issue) => issue.code) ?? []
  const hasVideoPlaybackRecoveryBlock =
    focusedCrawlSession?.status === 'paused' &&
    canRetryFocusedTask &&
    retryIssueCodes.includes('video_playback_unrecovered')
  const latestVideoPlaybackUnrecoveredEvent =
    focusedRecentEvents.find((event) => event.eventType === 'video_playback_unrecovered') ?? null
  const videoPlaybackRecoveryTarget =
    evidenceSelection?.anchor?.platformVideoId ??
    (typeof latestVideoPlaybackUnrecoveredEvent?.eventData?.platformVideoId === 'string'
      ? latestVideoPlaybackUnrecoveredEvent.eventData.platformVideoId
      : null) ??
    common.none
  const aiRecoveryBucket = getAiRecoveryReasonBucket({
    hasAiInvalidJsonPause,
    issueCodes: retryIssueCodes,
    retryDiagnosticSourceValues,
  })
  const aiRecoveryCopy = getAiRecoveryCopy(aiRecoveryBucket, locale)
  const videoPlaybackRecoveryCopy = getVideoPlaybackRecoveryCopy(locale)
  const currentAnalysisProfileName =
    focusedCrawlSession?.analysisProfileName ??
    focusedSourcingTask?.analysisProfileName ??
    evidenceSelection?.aiAnalysis?.analysisProfileName ??
    common.none

  return (
    <div className="page-stack">
      <TasksAutoRefresh enabled={shouldAutoRefresh} />
      <section className="page-hero">
        <div>
          <p className="eyebrow">{taskCopy.eyebrow}</p>
          <h1>{taskCopy.title}</h1>
          <p className="subtle-copy">
            {locale === 'zh-CN'
              ? '这里现在只服务当前焦点 run。顶部状态条会固定可见，右侧证据栏只展示当前 run 的当前证据，不再用别的 run 冒充。'
              : 'This page is now a run workbench: the sticky bar stays visible, and the evidence rail only shows evidence for the focused run.'}
          </p>
        </div>
      </section>

      {actionErrorNotice ? (
        <section className="surface-card section-card" style={{ padding: '18px 24px' }}>
          <strong>{actionErrorNotice.title}</strong>
          <p className="subtle-copy" style={{ marginTop: 8 }}>
            {actionErrorNotice.message}
          </p>
        </section>
      ) : null}

      {presetSaved || presetUpdated ? (
        <section className="surface-card section-card" style={{ padding: '18px 24px' }}>
          <strong>
            {presetSaved
              ? locale === 'zh-CN'
                ? '预设已保存。'
                : 'Preset saved.'
              : locale === 'zh-CN'
                ? '预设修改已保存。'
                : 'Preset changes saved.'}
          </strong>
          <p className="subtle-copy" style={{ marginTop: 8 }}>
            {locale === 'zh-CN'
              ? `${presetName || '这个预设'} 已经写入数据库，并会立即出现在配置区的预设列表里。`
              : `${presetName || 'This preset'} has been saved and is available in the controls panel immediately.`}
          </p>
        </section>
      ) : null}

      {analysisProfileSaved || analysisProfileUpdated ? (
        <section className="surface-card section-card" style={{ padding: '18px 24px' }}>
          <strong>
            {analysisProfileSaved
              ? locale === 'zh-CN'
                ? '判断依据已保存。'
                : 'Analysis profile saved.'
              : locale === 'zh-CN'
                ? '判断依据修改已保存。'
                : 'Analysis profile changes saved.'}
          </strong>
          <p className="subtle-copy" style={{ marginTop: 8 }}>
            {locale === 'zh-CN'
              ? `${analysisProfileName || '这个判断依据'} 已经写入数据库，并可在详细设置区选择。`
              : `${analysisProfileName || 'This analysis profile'} has been saved and is now selectable in detailed settings.`}
          </p>
        </section>
      ) : null}

      {taskHidden ? (
        <section className="surface-card section-card" style={{ padding: '18px 24px' }}>
          <strong>{locale === 'zh-CN' ? '任务已从任务页主列表中隐藏。' : 'Task hidden from the main task list.'}</strong>
          <p className="subtle-copy" style={{ marginTop: 8 }}>
            {locale === 'zh-CN'
              ? `${taskName || '该业务任务'} 和它关联的采集 runs 已从任务页主列表隐藏。底层 candidate / video 数据仍然保留，不会被物理删除。`
              : `${taskName || 'This sourcing task'} and its visible crawl runs are now hidden from the main tasks page. Candidate and video data remain stored.`}
          </p>
        </section>
      ) : null}

      {runBlocked ? (
        <section className="surface-card section-card" style={{ padding: '18px 24px' }}>
          <strong>{locale === 'zh-CN' ? '这次没有真正启动采集任务。' : 'The crawl did not actually start.'}</strong>
          <p className="subtle-copy" style={{ marginTop: 8 }}>
            {locale === 'zh-CN'
              ? `当前会话状态还是“${getStatusLabel(blockedSessionState || 'checking', locale)}”，系统只触发了会话检查，没有创建新的采集任务。请先把会话刷新到“可用”，再重新点击“启动采集任务”。`
              : `The selected session is still "${getStatusLabel(blockedSessionState || 'checking', locale)}". The app only triggered a session check and did not create a new crawl run.`}
          </p>
        </section>
      ) : null}

      {runStarted ? (
        <section className="surface-card section-card" style={{ padding: '18px 24px' }}>
          <strong>{locale === 'zh-CN' ? '采集任务已启动。' : 'Crawl started.'}</strong>
          <p className="subtle-copy" style={{ marginTop: 8 }}>
            {locale === 'zh-CN'
              ? `已经创建新的采集记录${crawlSessionId ? `（ID: ${crawlSessionId}）` : ''}，本页会自动刷新，后续状态会在工作台和下方历史列表更新。`
              : `A new crawl session${crawlSessionId ? ` (${crawlSessionId})` : ''} has been created. This page will refresh automatically while the run is active.`}
          </p>
        </section>
      ) : null}

      <TasksWorkbenchShell
        stickyBar={
          focusResolution.focusState === 'requested_run_missing' ? (
            <div className="tasks-workbench-bar-content">
              <div>
                <p className="eyebrow">{locale === 'zh-CN' ? '当前焦点' : 'Current focus'}</p>
                <strong>{locale === 'zh-CN' ? '指定 run 不存在或已隐藏' : 'Requested run missing or hidden'}</strong>
                <p className="subtle-copy">{focusResolution.focusReason}</p>
              </div>
              <div className="inline-meta">
                <span className="tag status-danger">{focusResolution.focusBadge}</span>
                <a href="/tasks" className="secondary-button">
                  {locale === 'zh-CN' ? '返回默认工作台' : 'Back to workbench'}
                </a>
              </div>
            </div>
          ) : focusedCrawlSession && focusedSummary ? (
            <div className="tasks-workbench-bar-content">
              <div>
                <p className="eyebrow">{locale === 'zh-CN' ? '当前焦点' : 'Current focus'}</p>
                <strong>{focusedCrawlSession.keywordText}</strong>
                <p className="subtle-copy">
                  crawlSessionId: {focusedCrawlSession.id}
                  {focusedCrawlSession.sourcingTaskId ? ` · sourcingTaskId: ${focusedCrawlSession.sourcingTaskId}` : ''}
                </p>
                <p className="subtle-copy">{focusResolution.focusReason}</p>
              </div>
              <div className="inline-meta">
                <span className="tag tag-evidence">{focusResolution.focusBadge}</span>
                <StatusPill value={focusedCrawlSession.status} locale={locale} />
                {focusedSourcingTask ? <StatusPill value={focusedSourcingTask.status} locale={locale} /> : null}
                <span className={`status-pill status-${focusedSummary.healthLevel === 'ok' ? 'success' : focusedSummary.healthLevel}`}>
                  {getHealthLabel(focusedSummary.healthLevel, locale)}
                </span>
                <span className="tag">{locale === 'zh-CN' ? '阶段' : 'Stage'}: {getStageLabel(focusedSummary.currentStage, locale)}</span>
                <span className="tag">{locale === 'zh-CN' ? '当前动作' : 'Action'}: {summarizedCurrentAction ?? common.none}</span>
                {focusedSummary.waitingReason ? (
                  <span className="tag">{locale === 'zh-CN' ? '等待原因' : 'Waiting'}: {summarizedWaitingReason}</span>
                ) : null}
                {focusedSummary.blockingReason ? (
                  <span className="tag status-danger">{locale === 'zh-CN' ? '阻塞原因' : 'Blocking'}: {summarizedBlockingReason}</span>
                ) : null}
                <span className="tag">{locale === 'zh-CN' ? '判断依据' : 'Analysis profile'}: {currentAnalysisProfileName}</span>
                <span className="tag">{taskCopy.collectedCountLabel}: {focusedCrawlSession.collectedCount}/{focusedCrawlSession.collectedCountLimit}</span>
                <span className="tag">{locale === 'zh-CN' ? '待复核' : 'Ready'}: {focusedSourcingTask?.readyForReviewCount ?? 0}</span>
                <span className="tag">{locale === 'zh-CN' ? '轻规则淘汰' : 'Triaged'}: {focusedSourcingTask?.triagedOutCount ?? 0}</span>
                <span className="tag">{locale === 'zh-CN' ? '需重试' : 'Retry'}: {focusedSourcingTask?.retryNeededCount ?? 0}</span>
              </div>
            </div>
          ) : (
            <div className="tasks-workbench-bar-content">
              <div>
                <p className="eyebrow">{locale === 'zh-CN' ? '当前焦点' : 'Current focus'}</p>
                <strong>{locale === 'zh-CN' ? '工作台暂无可见 run' : 'No visible run yet'}</strong>
                <p className="subtle-copy">{focusResolution.focusReason}</p>
              </div>
              <div className="inline-meta">
                <span className="tag">{focusResolution.focusBadge}</span>
              </div>
            </div>
          )
        }
        mainPanel={
          focusResolution.focusState === 'requested_run_missing' ? (
            <div className="notice-card">
              <strong>{locale === 'zh-CN' ? '指定 run 不存在或已隐藏。' : 'The requested run does not exist or has been hidden.'}</strong>
              <p className="subtle-copy">
                {locale === 'zh-CN'
                  ? `URL 中指定的 crawlSessionId=${crawlSessionId} 当前没有可见记录，所以这里不会静默切换去展示别的 run。下方历史列表仍可保留，但不会冒充当前焦点。`
                  : `The crawlSessionId=${crawlSessionId} in the URL is not available, so the workbench will not silently fall back to a different run.`}
              </p>
            </div>
          ) : focusedCrawlSession && focusedSummary ? (
            <div className="tasks-workbench-main-stack">
              <section className="tasks-workbench-quickgrid">
                <article className="tasks-workbench-quickstart-card">
                  <div className="section-header">
                    <div>
                      <h2>{locale === 'zh-CN' ? '快速开始任务' : 'Quick start task'}</h2>
                      <p className="subtle-copy">
                        {locale === 'zh-CN'
                          ? '选择会话、预设和关键词后直接启动；复杂设置在下方详细区。'
                          : 'Pick session, preset, and keyword here. Detailed settings stay below.'}
                      </p>
                    </div>
                  </div>
                  {activeSession ? (
                    <div className="compact-empty-state">
                      <div className="inline-meta">
                        <span className="tag tag-evidence">
                          {common.session}: {localizeSessionName(activeSession.name, locale)}
                        </span>
                        <StatusPill value={activeSession.loginState} locale={locale} />
                      </div>
                      <p className="subtle-copy">{getSessionStateHint(locale, activeSession.loginState)}</p>
                    </div>
                  ) : null}
                  <TaskRunControlHelp locale={locale} />
                  <form action={startCrawlSessionAction} className="form-grid">
                    <input type="hidden" name="returnTo" value="/tasks" />
                    <div className="form-grid compact-two">
                      <div className="field">
                        <label htmlFor="quickSessionId">{taskCopy.fields.sessionId}</label>
                        <select id="quickSessionId" name="sessionId" defaultValue={activeSession?.id ?? ''}>
                          <option value="">{taskCopy.options.selectSession}</option>
                          {sessions.map((session) => (
                            <option key={session.id} value={session.id}>
                              {localizeSessionName(session.name, locale)} · {getStatusLabel(session.loginState, locale)}
                              {session.isActive ? ` (${taskCopy.options.active})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="quickPresetId">{taskCopy.fields.presetId}</label>
                        <select id="quickPresetId" name="presetId" defaultValue="">
                          <option value="">{taskCopy.options.noPreset}</option>
                          {presets.map((preset) => (
                            <option key={preset.id} value={preset.id}>
                              {preset.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <QuickAnalysisProfileHint
                      locale={locale}
                      defaultProfileName={defaultAnalysisProfileName}
                      presetProfiles={quickPresetAnalysisProfiles}
                    />
                    <div className="field">
                      <label htmlFor="quickKeywordText">{taskCopy.fields.keywordText}</label>
                      <input id="quickKeywordText" name="keywordText" placeholder={taskCopy.placeholders.keyword} />
                    </div>
                    <div className="action-row">
                      <PendingSubmitButton className="primary-button" pendingLabel={actionPendingLabel}>
                        {taskCopy.buttons.start}
                      </PendingSubmitButton>
                    </div>
                  </form>
                  <form action={launchSessionBrowserAction} className="action-row">
                    <input type="hidden" name="returnTo" value="/tasks" />
                    <input type="hidden" name="sessionId" value={activeSession?.id ?? ''} />
                    <input type="hidden" name="keywordText" value="" />
                    <PendingSubmitButton
                      className="secondary-button"
                      disabled={!activeSession}
                      pendingLabel={actionPendingLabel}
                    >
                      {taskCopy.buttons.open}
                    </PendingSubmitButton>
                  </form>
                </article>

                <article className="tasks-workbench-progress-card">
                  <div className="section-header">
                    <div>
                      <h2>{locale === 'zh-CN' ? '当前监控摘要' : 'Current monitoring summary'}</h2>
                      <p className="subtle-copy">
                        {locale === 'zh-CN'
                          ? '通过目标、采集进度、阶段和阻塞集中在这里。'
                          : 'Approval target, collection progress, stage, and blockers stay together here.'}
                      </p>
                    </div>
                  </div>
                  <div className="tasks-progress-group">
                    <div className="tasks-progress-row">
                      <div className="tasks-progress-copy">
                        <strong>{locale === 'zh-CN' ? '通过目标' : 'Approval target'}</strong>
                        <span>
                          {focusedSourcingTask
                            ? `${focusedSourcingTask.approvedCount}/${focusedSourcingTask.approvedCountTarget}`
                            : common.none}
                        </span>
                      </div>
                      <div className="progress-rail">
                        <div
                          className="progress-fill progress-fill-success"
                          style={{ width: `${activeTaskProgress?.approvedPercent ?? 0}%` }}
                        />
                      </div>
                    </div>
                    <div className="tasks-progress-row">
                      <div className="tasks-progress-copy">
                        <strong>{locale === 'zh-CN' ? '采集进度' : 'Collection progress'}</strong>
                        <span>{focusedCrawlSession.collectedCount}/{focusedCrawlSession.collectedCountLimit}</span>
                      </div>
                      <div className="progress-rail">
                        <div
                          className="progress-fill"
                          style={{ width: `${activeRunProgress?.collectedPercent ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="tasks-segment-grid">
                    <div className="tasks-segment-card">
                      <span className="eyebrow">{locale === 'zh-CN' ? '判断依据' : 'Analysis profile'}</span>
                      <strong>{currentAnalysisProfileName}</strong>
                    </div>
                    <div className="tasks-segment-card">
                      <span className="eyebrow">{locale === 'zh-CN' ? '已采集' : 'Collected'}</span>
                      <strong>{focusedCrawlSession.collectedCount}</strong>
                    </div>
                    <div className="tasks-segment-card">
                      <span className="eyebrow">{locale === 'zh-CN' ? '待复核' : 'Ready for review'}</span>
                      <strong>{focusedSourcingTask?.readyForReviewCount ?? 0}</strong>
                    </div>
                    <div className="tasks-segment-card">
                      <span className="eyebrow">{locale === 'zh-CN' ? '已通过' : 'Approved'}</span>
                      <strong>{focusedSourcingTask?.approvedCount ?? focusedCrawlSession.approvedCount}</strong>
                    </div>
                    <div className="tasks-segment-card">
                      <span className="eyebrow">{locale === 'zh-CN' ? '需重试' : 'Retry'}</span>
                      <strong>{focusedSourcingTask?.retryNeededCount ?? 0}</strong>
                    </div>
                  </div>
                  <div className="tasks-stage-rail">
                    <div className="tasks-stage-node">
                      <span className={`tasks-stage-dot ${focusedMilestones.capturedFrames > 0 ? 'tasks-stage-dot-active' : ''}`} />
                      <div>
                        <strong>{locale === 'zh-CN' ? '截图' : 'Frames'}</strong>
                        <p className="subtle-copy">{focusedMilestones.capturedFrames}</p>
                      </div>
                    </div>
                    <div className="tasks-stage-node">
                      <span className={`tasks-stage-dot ${focusedMilestones.ocrCompleted + focusedMilestones.ocrFailed + focusedMilestones.ocrSkipped > 0 ? 'tasks-stage-dot-active' : ''}`} />
                      <div>
                        <strong>OCR</strong>
                        <p className="subtle-copy">
                          {focusedMilestones.ocrCompleted + focusedMilestones.ocrFailed + focusedMilestones.ocrSkipped}
                        </p>
                      </div>
                    </div>
                    <div className="tasks-stage-node">
                      <span className={`tasks-stage-dot ${focusedMilestones.analysisCompleted + focusedMilestones.analysisFailed > 0 ? 'tasks-stage-dot-active' : ''}`} />
                      <div>
                        <strong>AI</strong>
                        <p className="subtle-copy">{focusedMilestones.analysisCompleted + focusedMilestones.analysisFailed}</p>
                      </div>
                    </div>
                    <div className="tasks-stage-node">
                      <span className={`tasks-stage-dot ${focusedMilestones.candidateReadyForReview + focusedMilestones.candidateTriagedOut + focusedMilestones.candidateRetryNeeded > 0 ? 'tasks-stage-dot-active' : ''}`} />
                      <div>
                        <strong>{locale === 'zh-CN' ? '复核' : 'Review'}</strong>
                        <p className="subtle-copy">
                          {focusedMilestones.candidateReadyForReview +
                            focusedMilestones.candidateTriagedOut +
                            focusedMilestones.candidateRetryNeeded}
                        </p>
                      </div>
                    </div>
                  </div>
                </article>
              </section>

              <section className="tasks-workbench-status-card">
                <div className="section-header">
                  <div>
                    <h2>{locale === 'zh-CN' ? '当前运行状态' : 'Current run state'}</h2>
                    <p className="subtle-copy">
                      {locale === 'zh-CN'
                        ? '摘要优先；完整错误和 progressNote 收进下方。'
                        : 'Summary first; full errors and progressNote are tucked below.'}
                    </p>
                  </div>
                </div>
                <div className="inline-meta">
                  <StatusPill value={focusedCrawlSession.status} locale={locale} />
                  {focusedSourcingTask ? <StatusPill value={focusedSourcingTask.status} locale={locale} /> : null}
                  <span className={`status-pill status-${focusedSummary.healthLevel === 'ok' ? 'success' : focusedSummary.healthLevel}`}>
                    {getHealthLabel(focusedSummary.healthLevel, locale)}
                  </span>
                  <span className="tag">{locale === 'zh-CN' ? '阶段' : 'Stage'}: {getStageLabel(focusedSummary.currentStage, locale)}</span>
                  <span className="tag">{locale === 'zh-CN' ? '当前动作' : 'Action'}: {summarizedCurrentAction ?? common.none}</span>
                  {focusResolution.pausedDisposition ? (
                    <span className="tag">
                      {focusResolution.pausedDisposition.effectivePausedState}
                    </span>
                  ) : null}
                </div>
                {hasVideoPlaybackRecoveryBlock ? (
                  <div className="notice-card compact-notice-card" data-testid="tasks-video-playback-recovery">
                    <strong>{videoPlaybackRecoveryCopy.title}</strong>
                    <p className="subtle-copy">{videoPlaybackRecoveryCopy.reason}</p>
                    <p className="subtle-copy">{videoPlaybackRecoveryCopy.explanation}</p>
                    <div className="tasks-workbench-info-grid">
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">{locale === 'zh-CN' ? '恢复对象' : 'Recovery target'}</span>
                        <strong>{videoPlaybackRecoveryTarget}</strong>
                      </div>
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">{locale === 'zh-CN' ? '失败摘要' : 'Failure summary'}</span>
                        <strong>{summarizedBlockingReason ?? summarizedLastError ?? summarizedProgressNote ?? common.none}</strong>
                      </div>
                    </div>
                    <div className="compact-empty-state">
                      <p>{locale === 'zh-CN' ? '下一步' : 'Next steps'}</p>
                      {videoPlaybackRecoveryCopy.nextSteps.map((step) => (
                        <p key={step} className="subtle-copy">{step}</p>
                      ))}
                    </div>
                    <div className="action-row">
                      <form action={continueSourcingTaskAction} className="action-row">
                        <input type="hidden" name="sourcingTaskId" value={focusedSourcingTask?.id ?? ''} />
                        <PendingSubmitButton className="primary-button" pendingLabel={actionPendingLabel}>
                          {videoPlaybackRecoveryCopy.retryLabel}
                        </PendingSubmitButton>
                      </form>
                    </div>
                    {(focusedCrawlSession.lastErrorText || focusedCrawlSession.progressNote) ? (
                      <details className="tasks-workbench-details">
                        <summary>{videoPlaybackRecoveryCopy.detailsLabel}</summary>
                        {focusedCrawlSession.progressNote ? (
                          <p className="subtle-copy">{focusedCrawlSession.progressNote}</p>
                        ) : null}
                        {focusedCrawlSession.lastErrorText ? (
                          <p className="subtle-copy">{focusedCrawlSession.lastErrorText}</p>
                        ) : null}
                      </details>
                    ) : null}
                  </div>
                ) : null}
                {hasRetryEvidenceGateBlock && !hasVideoPlaybackRecoveryBlock ? (
                  <div className="notice-card compact-notice-card" data-testid="tasks-retry-diagnostic">
                    <strong>{aiRecoveryCopy.title}</strong>
                    <p className="subtle-copy">{aiRecoveryCopy.reason}</p>
                    <p className="subtle-copy">{aiRecoveryCopy.explanation}</p>
                    <div className="tasks-workbench-info-grid">
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">{locale === 'zh-CN' ? '当前 AI provider' : 'Current AI provider'}</span>
                        <strong>{evidenceSelection?.aiAnalysis?.providerLabel ?? evidenceSelection?.aiAnalysis?.providerMode ?? common.none}</strong>
                      </div>
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">{locale === 'zh-CN' ? '当前判断依据' : 'Current analysis profile'}</span>
                        <strong>{currentAnalysisProfileName}</strong>
                      </div>
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">{locale === 'zh-CN' ? '失败摘要' : 'Failure summary'}</span>
                        <strong>{summarizedBlockingReason ?? summarizedLastError ?? summarizedAiFailureReason ?? common.none}</strong>
                      </div>
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">{locale === 'zh-CN' ? '最近失败对象' : 'Latest failed target'}</span>
                        <strong>
                          {evidenceSelection?.anchor
                            ? `${evidenceSelection.anchor.platformVideoId} / ${evidenceSelection.anchor.candidateId}`
                            : common.none}
                        </strong>
                      </div>
                    </div>
                    <div className="compact-empty-state">
                      <p>{locale === 'zh-CN' ? '下一步' : 'Next steps'}</p>
                      {aiRecoveryCopy.nextSteps.map((step) => (
                        <p key={step} className="subtle-copy">{step}</p>
                      ))}
                    </div>
                    <div className="action-row">
                      <Link href="/" className="secondary-button">
                        {aiRecoveryCopy.probeLabel}
                      </Link>
                      <form action={continueSourcingTaskAction} className="action-row">
                        <input type="hidden" name="sourcingTaskId" value={focusedSourcingTask?.id ?? ''} />
                        <PendingSubmitButton className="primary-button" pendingLabel={actionPendingLabel}>
                          {aiRecoveryCopy.retryLabel}
                        </PendingSubmitButton>
                      </form>
                    </div>
                    {(focusedCrawlSession.lastErrorText || focusedCrawlSession.progressNote || evidenceSelection?.aiAnalysis?.failureReason) ? (
                      <details className="tasks-workbench-details">
                        <summary>{aiRecoveryCopy.detailsLabel}</summary>
                        {focusedCrawlSession.progressNote ? (
                          <p className="subtle-copy">{focusedCrawlSession.progressNote}</p>
                        ) : null}
                        {focusedCrawlSession.lastErrorText ? (
                          <p className="subtle-copy">{focusedCrawlSession.lastErrorText}</p>
                        ) : null}
                        {evidenceSelection?.aiAnalysis?.failureReason ? (
                          <p className="subtle-copy">{evidenceSelection.aiAnalysis.failureReason}</p>
                        ) : null}
                      </details>
                    ) : null}
                  </div>
                ) : null}
                {summarizedProgressNote ? (
                  <div className="notice-card compact-notice-card">
                    <strong>{locale === 'zh-CN' ? '当前摘要' : 'Current summary'}</strong>
                    <p className="subtle-copy">{summarizedProgressNote}</p>
                  </div>
                ) : null}
                {focusedCrawlSession.progressNote ? (
                  <details>
                    <summary>{locale === 'zh-CN' ? '完整 progressNote' : 'Full progressNote'}</summary>
                    <p className="subtle-copy">{focusedCrawlSession.progressNote}</p>
                  </details>
                ) : null}
                {summarizedLastError ? (
                  <div className="notice-card compact-notice-card">
                    <strong>{taskCopy.lastError}</strong>
                    <p className="subtle-copy">{summarizedLastError}</p>
                  </div>
                ) : null}
                {focusedCrawlSession.lastErrorText ? (
                  <details>
                    <summary>{locale === 'zh-CN' ? '展开完整错误' : 'Open full error'}</summary>
                    <p className="subtle-copy">{focusedCrawlSession.lastErrorText}</p>
                  </details>
                ) : null}
              </section>

              <section className="tasks-workbench-stage-card">
                <div className="section-header">
                  <div>
                    <h2>{locale === 'zh-CN' ? '当前视频阶段与状态' : 'Current video stage and status'}</h2>
                    <p className="subtle-copy">
                      {locale === 'zh-CN'
                        ? '当前阶段、OCR、AI、candidate 状态直接可见。'
                        : 'Current stage plus OCR, AI, and candidate state are shown directly.'}
                    </p>
                  </div>
                </div>
                <div className="tasks-workbench-stage-strip">
                  <div className="tasks-workbench-stage-pill">
                    <span className="eyebrow">{locale === 'zh-CN' ? '阶段' : 'Stage'}</span>
                    <strong>{getStageLabel(focusedSummary.currentStage, locale)}</strong>
                  </div>
                  <div className="tasks-workbench-stage-pill">
                    <span className="eyebrow">{locale === 'zh-CN' ? '动作' : 'Action'}</span>
                    <strong>{summarizedCurrentAction ?? common.none}</strong>
                  </div>
                  <div className="tasks-workbench-stage-pill">
                    <span className="eyebrow">{locale === 'zh-CN' ? '等待原因' : 'Waiting'}</span>
                    <strong>{summarizedWaitingReason ?? common.none}</strong>
                  </div>
                  <div className="tasks-workbench-stage-pill">
                    <span className="eyebrow">{locale === 'zh-CN' ? '阻塞原因' : 'Blocking'}</span>
                    <strong>{summarizedBlockingReason ?? common.none}</strong>
                  </div>
                </div>
                <div className="inline-meta">
                  {currentEventDetails.length > 0 ? (
                    currentEventDetails.map((detail) => (
                      <span className="tag tag-evidence" key={`${detail.label}:${detail.value}`}>
                        {detail.label}: {detail.value}
                      </span>
                    ))
                  ) : (
                    <span className="tag">{locale === 'zh-CN' ? '最新事件没有结构化 metadata' : 'Latest event has no structured metadata'}</span>
                  )}
                  <span className="tag tag-system">browser_attached: {focusedMilestones.browserAttached}</span>
                  <span className="tag tag-system">entered_playback_page: {focusedMilestones.enteredPlaybackPage}</span>
                  <span className="tag tag-system">waiting_for_video_stability: {focusedMilestones.waitingForVideoStability}</span>
                  <span className="tag tag-system">captured_frames: {focusedMilestones.capturedFrames}</span>
                  <span className="tag tag-system">ocr_completed: {focusedMilestones.ocrCompleted}</span>
                  <span className="tag tag-system">analysis_completed: {focusedMilestones.analysisCompleted}</span>
                  <span className="tag tag-system">candidate_ready_for_review: {focusedMilestones.candidateReadyForReview}</span>
                  <span className="tag tag-system">candidate_triaged_out: {focusedMilestones.candidateTriagedOut}</span>
                  <span className="tag tag-system">candidate_retry_needed: {focusedMilestones.candidateRetryNeeded}</span>
                </div>
              </section>

              <section
                className="tasks-workbench-event-stream"
                data-testid="tasks-workbench-event-stream"
              >
                <div className="section-header">
                  <div>
                    <h2>{locale === 'zh-CN' ? '最近事件流' : 'Recent event stream'}</h2>
                    <p className="subtle-copy">
                      {locale === 'zh-CN'
                        ? '时间正序显示；如果 eventData 可用，会直接显示结构化标签。'
                        : 'Events are shown oldest first with structured labels when eventData exists.'}
                    </p>
                  </div>
                </div>
                {focusedRecentEvents.length === 0 ? (
                  <div className="empty-state">
                    <p>{taskCopy.noEvents}</p>
                  </div>
                ) : (
                  <div className="tasks-workbench-scroll-panel">
                    {focusedRecentEvents.map((event) => {
                      const eventDetails = getStructuredEventDetails(event, locale)
                      return (
                        <div key={event.id} className="event-item">
                          <div className="event-meta">
                            <StatusPill value={event.eventType} locale={locale} />
                            <span className="subtle-copy">{formatTimestamp(event.createdAt, locale)}</span>
                          </div>
                          <p className="subtle-copy">{event.message}</p>
                          {eventDetails.length > 0 ? (
                            <div className="inline-meta">
                              {eventDetails.map((detail) => (
                                <span className="tag" key={`${event.id}:${detail.label}:${detail.value}`}>
                                  {detail.label}: {detail.value}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="subtle-copy">
                              {locale === 'zh-CN'
                                ? '无结构化 metadata'
                                : 'No structured metadata'}
                            </p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            </div>
          ) : (
            <div className="empty-state">
              <p>{taskCopy.emptyRuns}</p>
            </div>
          )
        }
        evidencePanel={
          focusResolution.focusState === 'requested_run_missing' ? (
            <div className="notice-card">
              <strong>{locale === 'zh-CN' ? '这里不会展示别的 run 的证据。' : 'Evidence from another run will not be shown here.'}</strong>
              <p className="subtle-copy">
                {locale === 'zh-CN'
                  ? '当前 URL 指向的 run 缺失或已隐藏，所以证据栏保持空态，不会串到其他 run。'
                  : 'The requested run is missing or hidden, so the evidence rail stays empty instead of crossing into another run.'}
              </p>
            </div>
          ) : evidenceSelection ? (
            <div className="tasks-workbench-evidence-stack">
              <div className="section-header">
                <div>
                  <h2>{locale === 'zh-CN' ? '当前证据' : 'Current evidence'}</h2>
                  <p className="subtle-copy">{evidenceSelection.selectionReason}</p>
                </div>
                <span className={`status-pill status-${evidenceSelection.status === 'ready' ? 'success' : evidenceSelection.status === 'no_data' ? 'info' : 'warning'}`}>
                  {getEvidenceStatusLabel(evidenceSelection.status, locale)}
                </span>
              </div>

              <div className="tasks-workbench-evidence-anchor">
                <p className="eyebrow">{locale === 'zh-CN' ? '为什么选中它' : 'Why this evidence was selected'}</p>
                {evidenceAnchorDetails.length > 0 ? (
                  <div className="inline-meta">
                    {evidenceAnchorDetails.map((detail) => (
                      <span className="tag tag-evidence" key={`${detail.label}:${detail.value}`}>
                        {detail.label}: {detail.value}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="subtle-copy">{locale === 'zh-CN' ? '暂无当前视频证据。' : 'No current video evidence.'}</p>
                )}
              </div>

              <div className="tasks-workbench-scroll-panel">
                {evidenceSelection.anchor && evidenceSelection.status !== 'no_data' ? (
                  <>
                    <section className="tasks-workbench-evidence-card">
                      <div className="section-header">
                        <div>
                          <h3>{locale === 'zh-CN' ? '当前视频证据包' : 'Current evidence bundle'}</h3>
                          <p className="subtle-copy">
                            {locale === 'zh-CN'
                              ? '同一视频的截图、OCR、AI、candidate 状态收成一组，方便连续盯盘。'
                              : 'Screenshot, OCR, AI, and candidate state are grouped for the same video.'}
                          </p>
                        </div>
                      </div>

                      <section className="tasks-workbench-evidence-section">
                        <p className="eyebrow">{locale === 'zh-CN' ? 'Candidate 状态' : 'Candidate state'}</p>
                        <div className="tasks-workbench-info-grid">
                          <div className="tasks-workbench-info-card">
                            <span className="eyebrow">workflowState</span>
                            <strong>{evidenceSelection.candidate?.workflowState ?? common.none}</strong>
                          </div>
                          <div className="tasks-workbench-info-card">
                            <span className="eyebrow">{locale === 'zh-CN' ? '状态原因' : 'State reason'}</span>
                            <strong>{summarizedCandidateStateReason ?? common.none}</strong>
                          </div>
                          <div className="tasks-workbench-info-card">
                            <span className="eyebrow">{locale === 'zh-CN' ? '失败原因' : 'Failure reason'}</span>
                            <strong>{summarizedAiFailureReason ?? common.none}</strong>
                          </div>
                        </div>
                        {evidenceSelection.candidate?.stateReason &&
                        summarizedCandidateStateReason !== evidenceSelection.candidate.stateReason ? (
                          <details className="tasks-workbench-details">
                            <summary>{locale === 'zh-CN' ? '展开完整状态原因' : 'Open full state reason'}</summary>
                            <p className="subtle-copy">{evidenceSelection.candidate.stateReason}</p>
                          </details>
                        ) : null}
                        {evidenceSelection.aiAnalysis?.failureReason &&
                        summarizedAiFailureReason !== evidenceSelection.aiAnalysis.failureReason ? (
                          <details className="tasks-workbench-details">
                            <summary>{locale === 'zh-CN' ? '展开完整失败原因' : 'Open full failure reason'}</summary>
                            <p className="subtle-copy">{evidenceSelection.aiAnalysis.failureReason}</p>
                          </details>
                        ) : null}
                      </section>

                      <section className="tasks-workbench-evidence-section">
                        <p className="eyebrow">{locale === 'zh-CN' ? '截图' : 'Screenshots'}</p>
                        <p className="subtle-copy">
                          {locale === 'zh-CN'
                            ? '图片统一通过 /api/frame-captures?path=... 渲染。'
                            : 'Images are rendered through /api/frame-captures?path=...'}
                        </p>
                        {evidenceSelection.frameCaptures.length === 0 && !evidenceSelection.pageContextCapture ? (
                          <p className="subtle-copy">{locale === 'zh-CN' ? '暂无截图记录。' : 'No screenshot rows yet.'}</p>
                        ) : (
                          <div className="tasks-workbench-image-grid">
                            {evidenceSelection.frameCaptures.map((frame) => (
                              <div key={`${frame.frameIndex}-${frame.requestedSecond}`} className="tasks-workbench-image-card">
                                <p className="subtle-copy">
                                  frame_{frame.frameIndex + 1} · t={frame.requestedSecond}s · {frame.captureStatus}
                                </p>
                                {frame.imagePath ? (
                                  <FrameLightboxGallery
                                    title={locale === 'zh-CN' ? '截图预览' : 'Screenshot preview'}
                                    emptyLabel={locale === 'zh-CN' ? '暂无截图记录。' : 'No screenshot rows yet.'}
                                    closeLabel={locale === 'zh-CN' ? '关闭' : 'Close'}
                                    frames={[
                                      {
                                        id: `${frame.frameIndex}-${frame.requestedSecond}`,
                                        imageUrl: buildFrameCaptureImageUrl(frame.imagePath),
                                        alt: `frame ${frame.frameIndex + 1}`,
                                        label: `frame_${frame.frameIndex + 1}`,
                                        meta: [`t=${frame.requestedSecond}s`, frame.captureStatus],
                                        thumbnailWidth: 220,
                                        thumbnailHeight: 392,
                                        lightboxWidth: 720,
                                        lightboxHeight: 1280,
                                        thumbnailClassName: 'tasks-workbench-image',
                                      },
                                    ]}
                                  />
                                ) : (
                                  <div className="empty-state" style={{ padding: 12 }}>
                                    <p>{locale === 'zh-CN' ? '截图文件缺失/不可读取' : 'Screenshot file missing or unreadable'}</p>
                                  </div>
                                )}
                                {frame.imagePath ? (
                                  <p className="subtle-copy">{buildFrameCaptureImageUrl(frame.imagePath)}</p>
                                ) : null}
                              </div>
                            ))}
                            {evidenceSelection.pageContextCapture ? (
                              <div className="tasks-workbench-image-card">
                                <p className="subtle-copy">
                                  page_context · {evidenceSelection.pageContextCapture.captureStatus}
                                </p>
                                {evidenceSelection.pageContextCapture.imagePath ? (
                                  <>
                                    <FrameLightboxGallery
                                      title={locale === 'zh-CN' ? '页面上下文截图' : 'Page context screenshot'}
                                      emptyLabel={locale === 'zh-CN' ? '暂无截图记录。' : 'No screenshot rows yet.'}
                                      closeLabel={locale === 'zh-CN' ? '关闭' : 'Close'}
                                      frames={[
                                        {
                                          id: 'page-context',
                                          imageUrl: buildFrameCaptureImageUrl(evidenceSelection.pageContextCapture.imagePath),
                                          alt: 'page context',
                                          label: 'page_context',
                                          meta: [evidenceSelection.pageContextCapture.captureStatus],
                                          thumbnailWidth: 220,
                                          thumbnailHeight: 310,
                                          lightboxWidth: 960,
                                          lightboxHeight: 540,
                                          thumbnailClassName: 'tasks-workbench-image',
                                        },
                                      ]}
                                    />
                                    <p className="subtle-copy">
                                      {buildFrameCaptureImageUrl(evidenceSelection.pageContextCapture.imagePath)}
                                    </p>
                                  </>
                                ) : (
                                  <div className="empty-state" style={{ padding: 12 }}>
                                    <p>{locale === 'zh-CN' ? '截图文件缺失/不可读取' : 'Screenshot file missing or unreadable'}</p>
                                  </div>
                                )}
                              </div>
                            ) : null}
                          </div>
                        )}
                      </section>

                      <section className="tasks-workbench-evidence-section">
                        <p className="eyebrow">{locale === 'zh-CN' ? 'OCR 摘要' : 'OCR summary'}</p>
                        <div className="tasks-workbench-ocr-block">
                          {evidenceTextSummary.length > 0 ? (
                            evidenceTextSummary.map((line) => (
                              <p key={line} className="subtle-copy">{line}</p>
                            ))
                          ) : (
                            <p className="subtle-copy">{locale === 'zh-CN' ? '没有可见 OCR 文本。' : 'No OCR text is available.'}</p>
                          )}
                        </div>
                      </section>

                      <section className="tasks-workbench-evidence-section">
                        <p className="eyebrow">{locale === 'zh-CN' ? 'AI 摘要' : 'AI summary'}</p>
                        <div className="tasks-workbench-info-grid">
                          <div className="tasks-workbench-info-card">
                            <span className="eyebrow">provider</span>
                            <strong>{evidenceSelection.aiAnalysis?.providerLabel ?? evidenceSelection.aiAnalysis?.providerMode ?? common.none}</strong>
                          </div>
                          <div className="tasks-workbench-info-card">
                            <span className="eyebrow">{locale === 'zh-CN' ? '判断依据' : 'Analysis profile'}</span>
                            <strong>{evidenceSelection.aiAnalysis?.analysisProfileName ?? currentAnalysisProfileName}</strong>
                          </div>
                          <div className="tasks-workbench-info-card">
                            <span className="eyebrow">analysisStatus</span>
                            <strong>{evidenceSelection.aiAnalysis?.analysisStatus ?? common.none}</strong>
                          </div>
                          <div className="tasks-workbench-info-card">
                            <span className="eyebrow">decision</span>
                            <strong>{aiSummary.decision ?? common.none}</strong>
                          </div>
                        </div>
                        <p className="subtle-copy">{summarizedAiReason ?? (locale === 'zh-CN' ? '暂无 AI 原因摘要。' : 'No AI reason summary.')}</p>
                        {(aiSummary.reason ?? evidenceSelection.aiAnalysis?.failureReason) &&
                        summarizedAiReason !== (aiSummary.reason ?? evidenceSelection.aiAnalysis?.failureReason) ? (
                          <details className="tasks-workbench-details">
                            <summary>{locale === 'zh-CN' ? '展开完整 AI 原因' : 'Open full AI reason'}</summary>
                            <p className="subtle-copy">{aiSummary.reason ?? evidenceSelection.aiAnalysis?.failureReason}</p>
                          </details>
                        ) : null}
                        {evidenceSelection.aiAnalysis?.rawResultJson ? (
                          <details className="tasks-workbench-details">
                            <summary>{locale === 'zh-CN' ? '展开原始 JSON' : 'Expand raw JSON'}</summary>
                            {aiSummary.parseError ? (
                              <p className="subtle-copy">
                                {locale === 'zh-CN' ? 'JSON 解析失败，以下显示原始文本。' : 'JSON parsing failed; showing raw text.'}
                              </p>
                            ) : null}
                            <pre className="tasks-workbench-json">{evidenceSelection.aiAnalysis.rawResultJson}</pre>
                          </details>
                        ) : null}
                      </section>
                    </section>
                  </>
                ) : (
                  <section
                    className="tasks-workbench-evidence-card tasks-workbench-empty-evidence-card"
                    data-testid="tasks-evidence-empty-state-card"
                  >
                    <div className="section-header">
                      <div>
                        <h3>{locale === 'zh-CN' ? '当前证据状态' : 'Current evidence state'}</h3>
                        <p className="subtle-copy">{evidenceSelection.selectionReason}</p>
                      </div>
                    </div>
                    <div className="tasks-workbench-info-grid">
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">{locale === 'zh-CN' ? '当前阶段' : 'Current stage'}</span>
                        <strong>{focusedSummary ? getStageLabel(focusedSummary.currentStage, locale) : common.none}</strong>
                      </div>
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">{locale === 'zh-CN' ? '截图' : 'Frames'}</span>
                        <strong>{focusedMilestones.capturedFrames}</strong>
                      </div>
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">OCR</span>
                        <strong>
                          {focusedMilestones.ocrCompleted +
                            focusedMilestones.ocrFailed +
                            focusedMilestones.ocrSkipped}
                        </strong>
                      </div>
                      <div className="tasks-workbench-info-card">
                        <span className="eyebrow">AI</span>
                        <strong>{focusedMilestones.analysisCompleted + focusedMilestones.analysisFailed}</strong>
                      </div>
                    </div>
                    <div className="compact-empty-state">
                      <p>
                        {locale === 'zh-CN'
                          ? '当前 focused run 还没有可审计的视频证据包。'
                          : 'The focused run does not have an auditable video evidence bundle yet.'}
                      </p>
                      <p className="subtle-copy">
                        {focusedCrawlSession?.status === 'running'
                          ? locale === 'zh-CN'
                            ? '如果采集正在进行，等待截图、OCR 或 AI 阶段产生当前视频证据。'
                            : 'If collection is running, wait for frames, OCR, or AI to create current video evidence.'
                          : focusedCrawlSession?.status === 'paused'
                            ? locale === 'zh-CN'
                              ? '当前 run 已暂停，请先查看左侧运行状态里的阻塞摘要。'
                              : 'The run is paused; check the run-state summary for the blocker first.'
                            : locale === 'zh-CN'
                              ? '可以刷新当前状态，或从当前 run 的事件与错误摘要判断下一步。'
                              : 'Refresh the current state, or use this run’s event and error summaries for the next step.'}
                      </p>
                    </div>
                  </section>
                )}
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <p>{locale === 'zh-CN' ? '暂无当前证据。' : 'No current evidence.'}</p>
            </div>
          )
        }
        controlsPanel={
          <div className="tasks-workbench-controls-stack">
            <div className="section-header">
              <div>
                <h2>{locale === 'zh-CN' ? '开始前配置与任务操作' : 'Pre-run setup and task actions'}</h2>
                <p className="subtle-copy">
                  {locale === 'zh-CN'
                    ? '配置区默认折叠，但入口不能丢。'
                    : 'This panel stays collapsed by default, but the entry points remain available.'}
                </p>
              </div>
            </div>

            <div className="action-row">
              <a href="#tasks-start-form" className="secondary-button">
                {taskCopy.buttons.start}
              </a>
              <a href="#tasks-manual-form" className="secondary-button">
                {taskCopy.buttons.open}
              </a>
              {continueTask ? (
                <form action={continueSourcingTaskAction} className="action-row">
                  <input type="hidden" name="sourcingTaskId" value={continueTask.id} />
                  <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                    {continueTaskLabel}
                  </PendingSubmitButton>
                </form>
              ) : null}
              {focusedSourcingTask ? (
                <details className="task-card-confirm" style={{ marginTop: 0 }}>
                  <summary>{locale === 'zh-CN' ? '隐藏任务' : 'Hide task'}</summary>
                  <form action={hideSourcingTaskAction} className="action-row" style={{ marginTop: 10 }}>
                    <input type="hidden" name="sourcingTaskId" value={focusedSourcingTask.id} />
                    <input type="hidden" name="taskName" value={focusedSourcingTask.name} />
                    <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                      {locale === 'zh-CN' ? '确认隐藏此任务' : 'Confirm hide'}
                    </PendingSubmitButton>
                  </form>
                </details>
              ) : null}
            </div>

            <details className="tasks-workbench-details tasks-workbench-start-settings">
              <summary>
                {locale === 'zh-CN' ? '展开启动参数与预设配置' : 'Expand start parameters and preset settings'}
              </summary>
              <div className="tasks-workbench-details-body">
                <section id="tasks-start-form" className="tasks-workbench-subsection">
                  <div className="section-header">
                    <div>
                      <h3>{taskCopy.startTitle}</h3>
                      <p className="subtle-copy">{taskCopy.startDescription}</p>
                    </div>
                  </div>
                  {activeSession ? (
                    <div className="empty-state" style={{ alignItems: 'flex-start', marginBottom: 20 }}>
                      <p>
                        {common.session}: <strong>{localizeSessionName(activeSession.name, locale)}</strong> · {getStatusLabel(activeSession.loginState, locale)}
                      </p>
                      <p className="subtle-copy">{getSessionStateHint(locale, activeSession.loginState)}</p>
                      {activeSession.loginState !== 'ready' ? (
                        <form action={refreshSessionLoginStateAction} className="action-row">
                          <input type="hidden" name="sessionId" value={activeSession.id} />
                          <input type="hidden" name="keywordText" value="" />
                          <input type="hidden" name="returnTo" value="/tasks" />
                          <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                            {taskCopy.sessionExpiredCallToAction}
                          </PendingSubmitButton>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                  <form action={startCrawlSessionAction} className="form-grid">
                    <input type="hidden" name="returnTo" value="/tasks" />
                    <div className="form-grid compact-two">
                      <div className="field">
                        <label htmlFor="sessionId">{taskCopy.fields.sessionId}</label>
                        <select id="sessionId" name="sessionId" defaultValue={activeSession?.id ?? ''}>
                          <option value="">{taskCopy.options.selectSession}</option>
                          {sessions.map((session) => (
                            <option key={session.id} value={session.id}>
                              {localizeSessionName(session.name, locale)} · {getBrowserEngineLabel(session.browserEngine)} [{getStatusLabel(session.loginState, locale)}] {session.isActive ? `(${taskCopy.options.active})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="presetId">{taskCopy.fields.presetId}</label>
                        <select id="presetId" name="presetId" defaultValue="">
                          <option value="">{taskCopy.options.noPreset}</option>
                          {presets.map((preset) => (
                            <option key={preset.id} value={preset.id}>
                              {preset.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="startAnalysisProfileId">{locale === 'zh-CN' ? '判断依据' : 'Analysis profile'}</label>
                      <select id="startAnalysisProfileId" name="analysisProfileId" defaultValue="">
                        <option value="">{locale === 'zh-CN' ? '沿用预设或默认判断依据' : 'Use preset/default profile'}</option>
                        {analysisProfiles.map((profile) => (
                          <option key={profile.id} value={profile.id}>
                            {profile.name}
                          </option>
                        ))}
                      </select>
                      <p className="subtle-copy">
                        {locale === 'zh-CN'
                          ? '留空时会沿用预设绑定的判断依据；如果预设也没绑定，则使用默认判断依据。'
                          : 'Leave this empty to use the preset profile. If the preset has none, the default profile is used.'}
                      </p>
                    </div>
                    <div className="field">
                      <label htmlFor="keywordText">{taskCopy.fields.keywordText}</label>
                      <input id="keywordText" name="keywordText" placeholder={taskCopy.placeholders.keyword} />
                    </div>
                    <div className="action-row">
                      <PendingSubmitButton className="primary-button" pendingLabel={actionPendingLabel}>
                        {taskCopy.buttons.start}
                      </PendingSubmitButton>
                    </div>
                  </form>
                </section>

                <section id="tasks-manual-form" className="tasks-workbench-subsection">
                  <div className="section-header">
                    <div>
                      <h3>{taskCopy.manualTitle}</h3>
                      <p className="subtle-copy">{taskCopy.manualDescription}</p>
                    </div>
                  </div>
                  <form action={launchSessionBrowserAction} className="form-grid">
                    <input type="hidden" name="returnTo" value="/tasks" />
                    <div className="form-grid compact-two">
                      <div className="field">
                        <label htmlFor="launchSessionId">{taskCopy.fields.sessionId}</label>
                        <select id="launchSessionId" name="sessionId" defaultValue={activeSession?.id ?? ''}>
                          <option value="">{taskCopy.options.selectSession}</option>
                          {sessions.map((session) => (
                            <option key={session.id} value={session.id}>
                              {localizeSessionName(session.name, locale)} · {getBrowserEngineLabel(session.browserEngine)} [{getStatusLabel(session.loginState, locale)}]
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="launchKeywordText">{taskCopy.fields.launchKeywordText}</label>
                        <input id="launchKeywordText" name="keywordText" placeholder={taskCopy.placeholders.keyword} />
                      </div>
                    </div>
                    <div className="action-row">
                      <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                        {taskCopy.buttons.open}
                      </PendingSubmitButton>
                    </div>
                  </form>
                </section>

                <section className="tasks-workbench-subsection">
                  <div className="section-header">
                    <div>
                      <h3>{taskCopy.createTitle}</h3>
                      <p className="subtle-copy">{taskCopy.createDescription}</p>
                    </div>
                  </div>
                  <form action={createTaskPresetAction} className="form-grid">
                    <div className="field">
                      <label htmlFor="name">{taskCopy.fields.name}</label>
                      <input id="name" name="name" placeholder={taskCopy.placeholders.presetName} required />
                    </div>
                    <div className="field">
                      <label htmlFor="presetKeywordText">{taskCopy.fields.defaultKeyword}</label>
                      <input id="presetKeywordText" name="keywordText" placeholder={taskCopy.placeholders.keyword} />
                    </div>
                    <div className="form-grid compact-two">
                      <div className="field">
                        <label htmlFor="approvedCountTarget">{taskCopy.fields.approvedCountTarget}</label>
                        <input id="approvedCountTarget" name="approvedCountTarget" defaultValue="20" inputMode="numeric" />
                      </div>
                      <div className="field">
                        <label htmlFor="collectedCountLimit">{taskCopy.fields.collectedCountLimit}</label>
                        <input id="collectedCountLimit" name="collectedCountLimit" defaultValue="100" inputMode="numeric" />
                      </div>
                    </div>
                    <div className="form-grid compact-two">
                      <div className="field">
                        <label htmlFor="maxDurationSeconds">{taskCopy.fields.maxDurationSeconds}</label>
                        <input id="maxDurationSeconds" name="maxDurationSeconds" defaultValue="25" inputMode="numeric" />
                      </div>
                      <div className="field">
                        <label htmlFor="frameTimestamps">{taskCopy.fields.frameTimestamps}</label>
                        <input id="frameTimestamps" name="frameTimestamps" defaultValue="1,3,8" />
                      </div>
                      <div className="field">
                        <label htmlFor="commentsLimit">{taskCopy.fields.commentsLimit}</label>
                        <input id="commentsLimit" name="commentsLimit" defaultValue="3" inputMode="numeric" />
                      </div>
                    </div>
                    <div className="form-grid compact-two">
                      <div className="field">
                        <label htmlFor="aiProviderMode">{taskCopy.fields.aiProviderMode}</label>
                        <select id="aiProviderMode" name="aiProviderMode" defaultValue="off">
                          <option value="off">{taskCopy.options.aiOff}</option>
                          <option value="local">{taskCopy.options.aiLocal}</option>
                          <option value="cloud">{taskCopy.options.aiCloud}</option>
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="captureComments">{taskCopy.fields.captureComments}</label>
                        <input id="captureComments" name="captureComments" type="checkbox" defaultChecked />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="createAnalysisProfileId">{locale === 'zh-CN' ? '判断依据' : 'Analysis profile'}</label>
                      <select id="createAnalysisProfileId" name="analysisProfileId" defaultValue="">
                        <option value="">{locale === 'zh-CN' ? '默认判断依据' : 'Default analysis profile'}</option>
                        {analysisProfiles.map((profile) => (
                          <option key={profile.id} value={profile.id}>
                            {profile.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="action-row">
                      <PendingSubmitButton className="primary-button" pendingLabel={actionPendingLabel}>
                        {taskCopy.buttons.savePreset}
                      </PendingSubmitButton>
                    </div>
                  </form>
                </section>

                <section className="tasks-workbench-subsection">
                  <div className="section-header">
                    <div>
                      <h3>{locale === 'zh-CN' ? '已有预设' : 'Existing presets'}</h3>
                      <p className="subtle-copy">
                        {locale === 'zh-CN'
                          ? '可直接修改目标通过数、采集上限、时长、截帧时间点和 AI 模式，也可以隐藏旧预设。'
                          : 'Edit preset values or hide old presets.'}
                      </p>
                    </div>
                  </div>
                  <div className="stack-list">
                    {presets.length === 0 ? (
                      <div className="empty-state">
                        <p>{locale === 'zh-CN' ? '还没有可编辑的预设。' : 'No presets available yet.'}</p>
                      </div>
                    ) : (
                      presets.map((preset) => (
                        <article key={preset.id} className="stack-item">
                          <form action={updateTaskPresetAction} className="form-grid">
                            <input type="hidden" name="presetId" value={preset.id} />
                            <div className="field">
                              <label htmlFor={`preset-name-${preset.id}`}>{taskCopy.fields.name}</label>
                              <input id={`preset-name-${preset.id}`} name="name" defaultValue={preset.name} required />
                            </div>
                            <div className="field">
                              <label htmlFor={`preset-keyword-${preset.id}`}>{taskCopy.fields.defaultKeyword}</label>
                              <input id={`preset-keyword-${preset.id}`} name="keywordText" defaultValue={preset.keywordText} />
                            </div>
                            <div className="form-grid compact-two">
                              <div className="field">
                                <label htmlFor={`preset-approved-${preset.id}`}>{taskCopy.fields.approvedCountTarget}</label>
                                <input id={`preset-approved-${preset.id}`} name="approvedCountTarget" defaultValue={preset.approvedCountTarget} inputMode="numeric" />
                              </div>
                              <div className="field">
                                <label htmlFor={`preset-collected-${preset.id}`}>{taskCopy.fields.collectedCountLimit}</label>
                                <input id={`preset-collected-${preset.id}`} name="collectedCountLimit" defaultValue={preset.collectedCountLimit} inputMode="numeric" />
                              </div>
                            </div>
                            <div className="form-grid compact-two">
                              <div className="field">
                                <label htmlFor={`preset-duration-${preset.id}`}>{taskCopy.fields.maxDurationSeconds}</label>
                                <input id={`preset-duration-${preset.id}`} name="maxDurationSeconds" defaultValue={preset.maxDurationSeconds} inputMode="numeric" />
                              </div>
                              <div className="field">
                                <label htmlFor={`preset-frames-${preset.id}`}>{taskCopy.fields.frameTimestamps}</label>
                                <input id={`preset-frames-${preset.id}`} name="frameTimestamps" defaultValue={preset.frameTimestamps.join(',')} />
                              </div>
                            </div>
                            <div className="form-grid compact-two">
                              <div className="field">
                                <label htmlFor={`preset-comments-${preset.id}`}>{taskCopy.fields.commentsLimit}</label>
                                <input id={`preset-comments-${preset.id}`} name="commentsLimit" defaultValue={preset.commentsLimit} inputMode="numeric" />
                              </div>
                              <div className="field">
                                <label htmlFor={`preset-ai-${preset.id}`}>{taskCopy.fields.aiProviderMode}</label>
                                <select id={`preset-ai-${preset.id}`} name="aiProviderMode" defaultValue={preset.aiProviderMode}>
                                  <option value="off">{taskCopy.options.aiOff}</option>
                                  <option value="local">{taskCopy.options.aiLocal}</option>
                                  <option value="cloud">{taskCopy.options.aiCloud}</option>
                                </select>
                              </div>
                            </div>
                            <div className="field">
                              <label htmlFor={`preset-analysis-profile-${preset.id}`}>{locale === 'zh-CN' ? '判断依据' : 'Analysis profile'}</label>
                              <select
                                id={`preset-analysis-profile-${preset.id}`}
                                name="analysisProfileId"
                                defaultValue={preset.analysisProfileId ?? ''}
                              >
                                <option value="">{locale === 'zh-CN' ? '默认判断依据' : 'Default analysis profile'}</option>
                                {analysisProfiles.map((profile) => (
                                  <option key={profile.id} value={profile.id}>
                                    {profile.name}
                                  </option>
                                ))}
                              </select>
                              <p className="subtle-copy">
                                {locale === 'zh-CN'
                                  ? `当前绑定：${preset.analysisProfileName ?? '默认判断依据'}`
                                  : `Current binding: ${preset.analysisProfileName ?? 'Default analysis profile'}`}
                              </p>
                            </div>
                            <div className="field">
                              <label htmlFor={`preset-capture-comments-${preset.id}`}>{taskCopy.fields.captureComments}</label>
                              <input id={`preset-capture-comments-${preset.id}`} name="captureComments" type="checkbox" defaultChecked={preset.captureComments} />
                            </div>
                            <div className="action-row">
                              <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                                {locale === 'zh-CN' ? '保存预设修改' : 'Save preset changes'}
                              </PendingSubmitButton>
                            </div>
                          </form>
                          <form action={hideTaskPresetAction} className="action-row" style={{ marginTop: 8 }}>
                            <input type="hidden" name="presetId" value={preset.id} />
                            <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                              {locale === 'zh-CN' ? '隐藏此预设' : 'Hide this preset'}
                            </PendingSubmitButton>
                          </form>
                        </article>
                      ))
                    )}
                  </div>
                </section>

              </div>
            </details>

            <details className="tasks-workbench-details tasks-workbench-profile-manager">
              <summary>{ANALYSIS_PROFILE_MANAGER_LABELS[locale]}</summary>
              <div className="tasks-workbench-details-body">
                      <p className="subtle-copy">
                        {locale === 'zh-CN'
                          ? '默认只显示入口，避免配置区继续膨胀。需要时再展开创建、编辑或隐藏判断依据。'
                          : 'This stays collapsed by default so the controls area does not become another giant configuration page.'}
                      </p>

                      <details className="tasks-workbench-details">
                        <summary>{locale === 'zh-CN' ? '新建判断依据' : 'Create analysis profile'}</summary>
                        <form action={createAnalysisProfileAction} className="form-grid">
                          <div className="field">
                            <label htmlFor="analysis-profile-name">{locale === 'zh-CN' ? '名称' : 'Name'}</label>
                            <input id="analysis-profile-name" name="name" required />
                          </div>
                          <div className="field">
                            <label htmlFor="analysis-profile-description">{locale === 'zh-CN' ? '说明' : 'Description'}</label>
                            <textarea id="analysis-profile-description" name="description" />
                          </div>
                          <div className="field">
                            <label htmlFor="analysis-profile-promptInstructions">promptInstructions</label>
                            <textarea
                              id="analysis-profile-promptInstructions"
                              name={ANALYSIS_PROFILE_FIELD_NAMES.promptInstructions}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="analysis-profile-jsonSchemaHint">jsonSchemaHint</label>
                            <textarea
                              id="analysis-profile-jsonSchemaHint"
                              name={ANALYSIS_PROFILE_FIELD_NAMES.jsonSchemaHint}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="analysis-profile-acceptanceNotes">acceptanceNotes</label>
                            <textarea
                              id="analysis-profile-acceptanceNotes"
                              name={ANALYSIS_PROFILE_FIELD_NAMES.acceptanceNotes}
                            />
                          </div>
                          <div className="action-row">
                            <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                              {locale === 'zh-CN' ? '保存判断依据' : 'Save analysis profile'}
                            </PendingSubmitButton>
                          </div>
                        </form>
                      </details>

                      <div className="stack-list">
                        {analysisProfiles.map((profile) => (
                          <article key={profile.id} className="stack-item">
                            <div className="inline-meta">
                              <strong>{profile.name}</strong>
                              {profile.isDefault ? (
                                <span className="tag tag-evidence">{locale === 'zh-CN' ? '默认' : 'Default'}</span>
                              ) : null}
                            </div>
                            <p className="subtle-copy">{profile.description || (locale === 'zh-CN' ? '暂无说明。' : 'No description.')}</p>
                            <details className="tasks-workbench-details">
                              <summary>{locale === 'zh-CN' ? '编辑判断依据' : 'Edit analysis profile'}</summary>
                              <form action={updateAnalysisProfileAction} className="form-grid">
                                <input type="hidden" name="analysisProfileId" value={profile.id} />
                                <div className="field">
                                  <label htmlFor={`analysis-profile-edit-name-${profile.id}`}>{locale === 'zh-CN' ? '名称' : 'Name'}</label>
                                  <input id={`analysis-profile-edit-name-${profile.id}`} name="name" defaultValue={profile.name} required />
                                </div>
                                <div className="field">
                                  <label htmlFor={`analysis-profile-edit-description-${profile.id}`}>{locale === 'zh-CN' ? '说明' : 'Description'}</label>
                                  <textarea id={`analysis-profile-edit-description-${profile.id}`} name="description" defaultValue={profile.description} />
                                </div>
                                <div className="field">
                                  <label htmlFor={`analysis-profile-edit-prompt-${profile.id}`}>promptInstructions</label>
                                  <textarea
                                    id={`analysis-profile-edit-prompt-${profile.id}`}
                                    name={ANALYSIS_PROFILE_FIELD_NAMES.promptInstructions}
                                    defaultValue={profile.promptInstructions}
                                  />
                                </div>
                                <div className="field">
                                  <label htmlFor={`analysis-profile-edit-schema-${profile.id}`}>jsonSchemaHint</label>
                                  <textarea
                                    id={`analysis-profile-edit-schema-${profile.id}`}
                                    name={ANALYSIS_PROFILE_FIELD_NAMES.jsonSchemaHint}
                                    defaultValue={profile.jsonSchemaHint}
                                  />
                                </div>
                                <div className="field">
                                  <label htmlFor={`analysis-profile-edit-acceptance-${profile.id}`}>acceptanceNotes</label>
                                  <textarea
                                    id={`analysis-profile-edit-acceptance-${profile.id}`}
                                    name={ANALYSIS_PROFILE_FIELD_NAMES.acceptanceNotes}
                                    defaultValue={profile.acceptanceNotes}
                                  />
                                </div>
                                <div className="action-row">
                                  <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                                    {locale === 'zh-CN' ? '保存判断依据修改' : 'Save analysis profile changes'}
                                  </PendingSubmitButton>
                                </div>
                              </form>
                            </details>
                            {!profile.isDefault ? (
                              <form action={hideAnalysisProfileAction} className="action-row" style={{ marginTop: 8 }}>
                                <input type="hidden" name="analysisProfileId" value={profile.id} />
                                <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                                  {locale === 'zh-CN' ? '隐藏此判断依据' : 'Hide this analysis profile'}
                                </PendingSubmitButton>
                              </form>
                            ) : null}
                          </article>
                        ))}
                      </div>
              </div>
            </details>
          </div>
        }
        runListPanel={
          <div className="tasks-workbench-lists">
            <section className="tasks-workbench-subsection">
              <div className="section-header">
                <div>
                  <h2>{taskCopy.recentTitle}</h2>
                  <p className="subtle-copy">
                    {locale === 'zh-CN'
                      ? '历史 run 可以保留，但会明确标注哪些不是当前焦点。'
                      : 'Historical runs remain visible, but anything not focused is marked as history.'}
                  </p>
                </div>
              </div>
              <div className="tasks-workbench-scroll-panel">
                {crawlSessions.length === 0 ? (
                  <div className="empty-state">
                    <p>{taskCopy.emptyRuns}</p>
                  </div>
                ) : (
                  crawlSessions.map((crawlSession) => {
                    const isFocused = focusedCrawlSession?.id === crawlSession.id
                    const pausedDisposition =
                      crawlSession.status === 'paused'
                        ? classifyPausedRunState({
                            crawlSession,
                            sourcingTask: crawlSession.sourcingTaskId
                              ? sourcingTasks.find((task) => task.id === crawlSession.sourcingTaskId) ?? null
                              : null,
                            isHidden: false,
                            nowIso: new Date().toISOString(),
                            ...runSignalsById[crawlSession.id],
                          })
                        : null

                    return (
                      <article key={crawlSession.id} className="stack-item">
                        <div className="section-header">
                          <div>
                            <strong>{crawlSession.keywordText}</strong>
                            <p className="subtle-copy">
                              crawlSessionId: {crawlSession.id}
                              {crawlSession.sourcingTaskId ? ` · sourcingTaskId: ${crawlSession.sourcingTaskId}` : ''}
                            </p>
                          </div>
                          <StatusPill value={crawlSession.status} locale={locale} />
                        </div>
                        <p className="subtle-copy">{crawlSession.progressNote ?? taskCopy.noProgress}</p>
                        <div className="inline-meta">
                          {isFocused ? (
                            <span className="tag tag-evidence">{locale === 'zh-CN' ? '当前焦点' : 'Current focus'}</span>
                          ) : (
                            <span className="tag">{locale === 'zh-CN' ? '历史项，非当前焦点' : 'History item, not current focus'}</span>
                          )}
                          <span className="tag">{taskCopy.collectedCountLabel}: {crawlSession.collectedCount}</span>
                          <span className="tag">{taskCopy.approvedCountLabel}: {crawlSession.approvedCount}</span>
                          <span className="tag">{locale === 'zh-CN' ? '判断依据' : 'Analysis profile'}: {crawlSession.analysisProfileName ?? common.none}</span>
                          <span className="tag">{locale === 'zh-CN' ? '创建时间' : 'Created'}: {formatTimestamp(crawlSession.createdAt, locale)}</span>
                          {pausedDisposition ? (
                            <span className="tag">
                              {pausedDisposition.effectivePausedState}
                            </span>
                          ) : null}
                        </div>
                      </article>
                    )
                  })
                )}
              </div>
            </section>

            <section className="tasks-workbench-subsection">
              <div className="section-header">
                <div>
                  <h2>{taskCopy.sourcingTasksTitle}</h2>
                  <p className="subtle-copy">{taskCopy.sourcingTasksDescription}</p>
                </div>
              </div>
              <div className="tasks-workbench-scroll-panel">
                {sourcingTasks.length === 0 ? (
                  <div className="empty-state">
                    <p>{taskCopy.noSourcingTasks}</p>
                  </div>
                ) : (
                  sourcingTasks.map((task) => (
                    <article key={task.id} className="stack-item task-card">
                      <div className="section-header">
                        <div>
                          <strong>{task.name}</strong>
                          <p className="subtle-copy">
                            {common.session}: {task.sessionProfileName ?? taskCopy.unknownSession} · {common.preset}: {task.presetName ?? taskCopy.nonePreset}
                          </p>
                          <p className="subtle-copy">
                            {locale === 'zh-CN' ? '判断依据' : 'Analysis profile'}: {task.analysisProfileName ?? common.none}
                          </p>
                        </div>
                        <StatusPill value={task.status} locale={locale} />
                      </div>
                      <p className="subtle-copy">{task.progressNote ?? taskCopy.noProgress}</p>
                      <div className="inline-meta task-card-metrics">
                        <span className="tag">{common.keyword}: {task.keywordText}</span>
                        <span className="tag">{taskCopy.approvedCountLabel}: {task.approvedCount}/{task.approvedCountTarget}</span>
                        <span className="tag">{taskCopy.collectedCountLabel}: {task.collectedCount}/{task.collectedCountLimit}</span>
                        <span className="tag">{locale === 'zh-CN' ? '待处理' : 'Queued'}: {task.queuedCount}</span>
                        <span className="tag">{locale === 'zh-CN' ? '待复核' : 'Review'}: {task.readyForReviewCount}</span>
                        <span className="tag">{locale === 'zh-CN' ? '轻规则淘汰' : 'Triaged out'}: {task.triagedOutCount}</span>
                        <span className="tag">{locale === 'zh-CN' ? '需重试' : 'Retry needed'}: {task.retryNeededCount}</span>
                      </div>
                      <div className="task-card-actions">
                        <div className="task-card-actions-primary">
                          {task.status === 'collected_limit_reached' && task.approvedCount < task.approvedCountTarget ? (
                            <form action={continueSourcingTaskAction} className="action-row">
                              <input type="hidden" name="sourcingTaskId" value={task.id} />
                              <PendingSubmitButton className="secondary-button task-card-button" pendingLabel={actionPendingLabel}>
                                {taskCopy.continueTask}
                              </PendingSubmitButton>
                            </form>
                          ) : task.status === 'active' && task.retryNeededCount > 0 ? (
                            <form action={continueSourcingTaskAction} className="action-row">
                              <input type="hidden" name="sourcingTaskId" value={task.id} />
                              <PendingSubmitButton className="secondary-button task-card-button" pendingLabel={actionPendingLabel}>
                                {locale === 'zh-CN' ? '继续/重试此任务' : 'Continue/retry this task'}
                              </PendingSubmitButton>
                            </form>
                          ) : (
                            <p className="subtle-copy task-card-action-hint">
                              {task.status === 'completed' || task.status === 'approval_target_reached'
                                ? locale === 'zh-CN'
                                  ? '这个业务任务已经完成，保留在这里方便回看统计。'
                                  : 'This sourcing task is completed and kept here for reference.'
                                : locale === 'zh-CN'
                                  ? '当前没有需要立即执行的补刷动作。'
                                  : 'No immediate continuation action is needed right now.'}
                            </p>
                          )}
                        </div>
                        <div className="task-card-actions-secondary">
                          <details className="task-card-confirm">
                            <summary>{locale === 'zh-CN' ? '删除/隐藏此任务' : 'Hide this task'}</summary>
                            <p className="subtle-copy">
                              {locale === 'zh-CN'
                                ? '这会把该 sourcing task 以及它关联的 crawl runs 从任务页主列表隐藏，但不会物理删除底层 candidate / video 数据。'
                                : 'This hides the sourcing task and its crawl runs from the main task list, while preserving candidate and video data.'}
                            </p>
                            <form action={hideSourcingTaskAction} className="action-row">
                              <input type="hidden" name="sourcingTaskId" value={task.id} />
                              <input type="hidden" name="taskName" value={task.name} />
                              <PendingSubmitButton className="secondary-button task-card-button" pendingLabel={actionPendingLabel}>
                                {locale === 'zh-CN' ? '确认隐藏此任务' : 'Confirm hide'}
                              </PendingSubmitButton>
                            </form>
                          </details>
                        </div>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </section>
          </div>
        }
      />
    </div>
  )
}
