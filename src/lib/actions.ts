'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { launchSessionBrowser } from '@/lib/browser/launch'
import { buildTikTokSearchUrl } from '@/lib/browser/paths'
import { normalizeFrameTimestamps } from '@/lib/domain/video-metrics'
import { isDetachedTsxLaunchError, preflightDetachedTsx, spawnDetachedTsx } from '@/lib/process'
import {
  collectTikTokSessionStateSample,
  inferTikTokSessionState,
  resolvePersistedTikTokSessionState,
} from '@/lib/tiktok/session-state'
import { extractTikTokVisibleMetrics, type ExtractedTikTokVisibleMetrics } from '@/lib/tiktok/extract-current-video'
import {
  createAnalysisProfile,
  createCrawlSession,
  createMetricRefreshSnapshot,
  createMonitoredAccount,
  createSessionProfile,
  createSourcingTask,
  createTaskPreset,
  extendSourcingTaskCollectedLimit,
  findBusyCrawlSessionForSession,
  getActiveSessionProfile,
  getAnalysisProfileById,
  getSourcingTaskById,
  getSessionProfileById,
  getTaskPresetById,
  getVideoRefreshTarget,
  hideAnalysisProfile,
  hideSessionProfile,
  hideTaskPreset,
  listSessionProfiles,
  resolveEffectiveAnalysisProfile,
  saveAnalysisEvaluation,
  setSourcingTaskUiVisibility,
  setActiveSessionProfile,
  updateAnalysisProfile,
  updateCrawlSessionStatus,
  updateSessionProfile,
  updateSessionProfileLoginState,
  updateTaskPreset,
} from '@/lib/repository'
import { resolveSecretSettingUpdate, updateRuntimeSettings } from '@/lib/runtime-settings'
import type { AnalysisEvaluationStatus, SessionLoginState, SessionProfile, TaskPreset } from '@/lib/types'

function safeRevalidatePath(path: string) {
  try {
    revalidatePath(path)
  } catch (error) {
    if (error instanceof Error && /static generation store missing in revalidatePath/i.test(error.message)) {
      return
    }

    throw error
  }
}

function revalidateCorePages() {
  safeRevalidatePath('/')
  safeRevalidatePath('/sessions')
  safeRevalidatePath('/tasks')
  safeRevalidatePath('/accounts')
}

type ActionReturnPath = '/sessions' | '/tasks' | '/accounts' | '/videos' | '/evaluations'

type ActionErrorCode =
  | 'missing_session_name'
  | 'missing_session_id'
  | 'session_not_found'
  | 'missing_preset_name'
  | 'missing_preset_id'
  | 'preset_not_found'
  | 'missing_task_id'
  | 'task_not_found'
  | 'task_missing_session'
  | 'task_already_complete'
  | 'continue_failed'
  | 'start_missing_session'
  | 'start_missing_keyword'
  | 'missing_account_handle'
  | 'missing_analysis_profile_name'
  | 'missing_analysis_profile_id'
  | 'analysis_profile_not_found'
  | 'evaluation_invalid_submission'
  | 'metric_refresh_missing_video'
  | 'metric_refresh_missing_source_url'
  | 'metric_refresh_missing_session'
  | 'metric_refresh_session_busy'
  | 'metric_refresh_no_metrics'
  | 'metric_refresh_failed'

const allowedActionReturnPaths = new Set<ActionReturnPath>([
  '/sessions',
  '/tasks',
  '/accounts',
  '/videos',
  '/evaluations',
])

function resolveActionReturnPath(formData: FormData, fallbackPath: ActionReturnPath) {
  const rawReturnTo = String(formData.get('returnTo') ?? '').trim()

  if (
    !rawReturnTo ||
    rawReturnTo.includes('\\') ||
    rawReturnTo.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(rawReturnTo)
  ) {
    return fallbackPath
  }

  let parsedUrl: URL
  try {
    parsedUrl = new URL(rawReturnTo, 'http://tkcclto.local')
  } catch {
    return fallbackPath
  }

  if (parsedUrl.origin !== 'http://tkcclto.local') {
    return fallbackPath
  }

  if (!allowedActionReturnPaths.has(parsedUrl.pathname as ActionReturnPath)) {
    return fallbackPath
  }

  return `${parsedUrl.pathname}${parsedUrl.search}`
}

function redirectActionError(formData: FormData, fallbackPath: ActionReturnPath, code: ActionErrorCode) {
  const returnPath = resolveActionReturnPath(formData, fallbackPath)
  const redirectUrl = new URL(returnPath, 'http://tkcclto.local')
  redirectUrl.searchParams.set('actionError', code)
  redirect(`${redirectUrl.pathname}${redirectUrl.search}`)
}

function shouldPersistMetricRefreshSnapshot(metrics: {
  likeCount: number | null
  commentCount: number | null
  favoriteCount: number | null
}) {
  return metrics.likeCount != null || metrics.commentCount != null || metrics.favoriteCount != null
}

type MetricRefreshPage = {
  goto(url: string, options: { waitUntil: 'domcontentloaded'; timeout: number }): Promise<unknown>
  waitForTimeout(timeoutMs: number): Promise<unknown>
  isClosed(): boolean
  close(): Promise<unknown>
}

type MetricRefreshActionDeps = {
  launchSessionBrowser(options: Parameters<typeof launchSessionBrowser>[0]): Promise<{
    context: {
      newPage(): Promise<MetricRefreshPage>
    }
  }>
  extractTikTokVisibleMetrics(page: MetricRefreshPage): Promise<ExtractedTikTokVisibleMetrics>
  metricExtractionTimeoutMs?: number
}

const defaultMetricRefreshActionDeps: MetricRefreshActionDeps = {
  launchSessionBrowser: launchSessionBrowser as MetricRefreshActionDeps['launchSessionBrowser'],
  extractTikTokVisibleMetrics: extractTikTokVisibleMetrics as MetricRefreshActionDeps['extractTikTokVisibleMetrics'],
}

async function withActionTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null

  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms.`))
        }, timeoutMs)
      }),
    ])
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

async function extractTikTokVisibleMetricsWithRetry(
  page: MetricRefreshPage,
  deps: Pick<MetricRefreshActionDeps, 'extractTikTokVisibleMetrics'>,
  timeoutMs = 12000,
) {
  const startedAt = Date.now()
  let latestMetrics: ExtractedTikTokVisibleMetrics = {
    url: null,
    likeCount: null,
    commentCount: null,
    favoriteCount: null,
  }

  while (Date.now() - startedAt < timeoutMs) {
    latestMetrics = await deps.extractTikTokVisibleMetrics(page)
    if (shouldPersistMetricRefreshSnapshot(latestMetrics)) {
      return latestMetrics
    }

    await page.waitForTimeout(1000)
  }

  return latestMetrics
}

function getWorkerLaunchFailureMessage(error: unknown, scriptRelativePath: string) {
  if (isDetachedTsxLaunchError(error)) {
    return `${error.message} Script: ${scriptRelativePath}.`
  }

  return `Worker launch failed (spawn_failed): Node could not spawn ${scriptRelativePath}.`
}

function updateSessionWorkerLaunchFailure(sessionId: string, error: unknown, scriptRelativePath: string) {
  updateSessionProfileLoginState({
    sessionId,
    loginState: 'uncertain',
    loginStateDetail: 'navigation_error',
    message: getWorkerLaunchFailureMessage(error, scriptRelativePath),
  })
}

function updateCrawlWorkerLaunchFailure(crawlSessionId: string, error: unknown, scriptRelativePath: string) {
  const message = getWorkerLaunchFailureMessage(error, scriptRelativePath)

  updateCrawlSessionStatus(crawlSessionId, 'failed', {
    progressNote: message,
    lastErrorText: message,
    finished: true,
  })
}

function runSessionWorker(scriptRelativePath: string, sessionId: string, keywordText: string, message: string) {
  try {
    preflightDetachedTsx(scriptRelativePath)
  } catch (error) {
    updateSessionWorkerLaunchFailure(sessionId, error, scriptRelativePath)
    return
  }

  updateSessionProfileLoginState({
    sessionId,
    loginState: 'checking',
    loginStateDetail: 'state_checking',
    message,
  })

  try {
    spawnDetachedTsx(scriptRelativePath, [sessionId, buildTikTokSearchUrl(keywordText)])
  } catch (error) {
    updateSessionWorkerLaunchFailure(sessionId, error, scriptRelativePath)
  }
}

function launchSessionForManualLogin(sessionId: string, _keywordText: string, message: string) {
  const scriptRelativePath = 'scripts/manual-session-launcher.ts'

  try {
    preflightDetachedTsx(scriptRelativePath)
  } catch (error) {
    updateSessionWorkerLaunchFailure(sessionId, error, scriptRelativePath)
    return
  }

  updateSessionProfileLoginState({
    sessionId,
    loginState: 'checking',
    loginStateDetail: 'unknown',
    message,
  })

  try {
    spawnDetachedTsx(scriptRelativePath, [sessionId, 'https://www.tiktok.com/'])
  } catch (error) {
    updateSessionWorkerLaunchFailure(sessionId, error, scriptRelativePath)
  }
}

function refreshSessionBrowserState(sessionId: string, keywordText: string, message: string) {
  runSessionWorker('scripts/check-session-state.ts', sessionId, keywordText, message)
}

function sessionNeedsAttention(state: SessionLoginState | undefined) {
  return state !== 'ready'
}

function sessionRefreshStateIsTerminal(state: SessionLoginState) {
  return state !== 'checking' && state !== 'uncertain'
}

async function refreshSessionBrowserStateInline(sessionId: string, keywordText: string) {
  const sessionProfile = getSessionProfileById(sessionId)
  if (!sessionProfile) {
    return null
  }

  updateSessionProfileLoginState({
    sessionId,
    loginState: 'checking',
    loginStateDetail: 'state_checking',
    message: 'Opening the saved browser profile and checking whether TikTok still looks usable.',
  })

  const initialUrl = buildTikTokSearchUrl(keywordText)
  const { page } = await launchSessionBrowser({
    sessionProfile,
    initialUrl,
    forceNavigateToInitialUrl: true,
  })

  const startedAt = Date.now()
  while (Date.now() - startedAt < 12000 && !page.isClosed()) {
    const sample = await collectTikTokSessionStateSample(page)
    const inferred = inferTikTokSessionState(sample)
    const resolved = resolvePersistedTikTokSessionState(sessionProfile.loginState, inferred)

    updateSessionProfileLoginState({
      sessionId,
      loginState: resolved.state,
      loginStateDetail: resolved.detail,
      message: resolved.message,
    })

    if (sessionRefreshStateIsTerminal(resolved.state)) {
      return getSessionProfileById(sessionId)
    }

    await page.waitForTimeout(1000)
  }

  updateSessionProfileLoginState({
    sessionId,
    loginState: 'uncertain',
    loginStateDetail: 'page_not_stable',
    message: 'The saved browser profile was opened, but the TikTok page did not stabilize into a clearly reusable state yet.',
  })

  return getSessionProfileById(sessionId)
}

export async function createSessionProfileAction(formData: FormData) {
  const name = String(formData.get('name') ?? '').trim()
  if (!name) {
    return redirectActionError(formData, '/sessions', 'missing_session_name')
  }

  const result = createSessionProfile({
    name,
    platformUsername: String(formData.get('platformUsername') ?? '').trim(),
    browserEngine: (String(formData.get('browserEngine') ?? 'chromium') ||
      'chromium') as SessionProfile['browserEngine'],
    notes: String(formData.get('notes') ?? '').trim(),
  })

  if (result.reusedExisting && result.session) {
    setActiveSessionProfile(result.session.id)
    updateSessionProfileLoginState({
      sessionId: result.session.id,
      loginState: result.session.loginState,
      loginStateDetail: result.session.loginStateDetail,
      message: result.session.platformUsername
        ? `已复用绑定到 @${result.session.platformUsername} 的现有会话档案。`
        : '已复用这个账号已有的会话档案。',
    })
  }

  revalidateCorePages()
}

export async function updateSessionProfileAction(formData: FormData) {
  const sessionId = String(formData.get('sessionId') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()

  if (!sessionId) {
    return redirectActionError(formData, '/sessions', 'missing_session_id')
  }

  if (!name) {
    return redirectActionError(formData, '/sessions', 'missing_session_name')
  }

  if (!getSessionProfileById(sessionId)) {
    return redirectActionError(formData, '/sessions', 'session_not_found')
  }

  updateSessionProfile({
    sessionId,
    name,
    platformUsername: String(formData.get('platformUsername') ?? '').trim(),
    browserEngine: (String(formData.get('browserEngine') ?? 'chromium') ||
      'chromium') as SessionProfile['browserEngine'],
    notes: String(formData.get('notes') ?? '').trim(),
  })

  revalidateCorePages()
  redirect('/sessions?sessionSaved=1')
}

export async function hideSessionProfileAction(formData: FormData) {
  const sessionId = String(formData.get('sessionId') ?? '').trim()
  if (!sessionId) {
    return redirectActionError(formData, '/sessions', 'missing_session_id')
  }

  if (!getSessionProfileById(sessionId)) {
    return redirectActionError(formData, '/sessions', 'session_not_found')
  }

  hideSessionProfile(sessionId)
  revalidateCorePages()
}

export async function setActiveSessionProfileAction(formData: FormData) {
  const sessionId = String(formData.get('sessionId') ?? '').trim()
  if (!sessionId) {
    return redirectActionError(formData, '/sessions', 'missing_session_id')
  }

  if (!getSessionProfileById(sessionId)) {
    return redirectActionError(formData, '/sessions', 'session_not_found')
  }

  setActiveSessionProfile(sessionId)
  revalidateCorePages()
}

export async function launchSessionBrowserAction(formData: FormData) {
  const sessionId = String(formData.get('sessionId') ?? '').trim()
  const keywordText = String(formData.get('keywordText') ?? '').trim()

  if (!sessionId) {
    return redirectActionError(formData, '/sessions', 'missing_session_id')
  }

  if (!getSessionProfileById(sessionId)) {
    return redirectActionError(formData, '/sessions', 'session_not_found')
  }

  launchSessionForManualLogin(
    sessionId,
    keywordText,
    '已在 TikTok 首页打开保存的浏览器档案。请在该窗口完成手动登录，然后点击“刷新状态”验证会话。',
  )
  revalidateCorePages()
}

export async function refreshSessionLoginStateAction(formData: FormData) {
  const sessionId = String(formData.get('sessionId') ?? '').trim()
  const keywordText = String(formData.get('keywordText') ?? '').trim()

  if (!sessionId) {
    return redirectActionError(formData, '/sessions', 'missing_session_id')
  }

  if (!getSessionProfileById(sessionId)) {
    return redirectActionError(formData, '/sessions', 'session_not_found')
  }

  refreshSessionBrowserState(
    sessionId,
    keywordText,
    '正在刷新已保存的登录状态，并检查这个 TikTok 账号当前是否仍可继续使用。',
  )
  revalidateCorePages()
}

export async function createTaskPresetAction(formData: FormData) {
  const name = String(formData.get('name') ?? '').trim()
  if (!name) {
    return redirectActionError(formData, '/tasks', 'missing_preset_name')
  }

  const analysisProfileId = String(formData.get('analysisProfileId') ?? '').trim() || null
  if (analysisProfileId && !getAnalysisProfileById(analysisProfileId)) {
    return redirectActionError(formData, '/tasks', 'analysis_profile_not_found')
  }

  const frameTimestamps = normalizeFrameTimestamps(
    String(formData.get('frameTimestamps') ?? '1,3,8'),
  )

  createTaskPreset({
    name,
    keywordText: String(formData.get('keywordText') ?? '').trim(),
    approvedCountTarget:
      Number.parseInt(String(formData.get('approvedCountTarget') ?? '20'), 10) || 20,
    collectedCountLimit:
      Number.parseInt(String(formData.get('collectedCountLimit') ?? '100'), 10) || 100,
    maxDurationSeconds:
      Number.parseInt(String(formData.get('maxDurationSeconds') ?? '25'), 10) || 25,
    frameTimestamps: frameTimestamps.length > 0 ? frameTimestamps : [1, 3, 8],
    aiProviderMode: (String(formData.get('aiProviderMode') ?? 'off') ||
      'off') as TaskPreset['aiProviderMode'],
    captureComments: formData.get('captureComments') === 'on',
    commentsLimit: Number.parseInt(String(formData.get('commentsLimit') ?? '3'), 10) || 3,
    analysisProfileId,
  })

  revalidateCorePages()
  redirect(`/tasks?presetSaved=1&presetName=${encodeURIComponent(name)}`)
}

export async function updateTaskPresetAction(formData: FormData) {
  const presetId = String(formData.get('presetId') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()

  if (!presetId) {
    return redirectActionError(formData, '/tasks', 'missing_preset_id')
  }

  if (!name) {
    return redirectActionError(formData, '/tasks', 'missing_preset_name')
  }

  if (!getTaskPresetById(presetId)) {
    return redirectActionError(formData, '/tasks', 'preset_not_found')
  }

  const analysisProfileId = String(formData.get('analysisProfileId') ?? '').trim() || null
  if (analysisProfileId && !getAnalysisProfileById(analysisProfileId)) {
    return redirectActionError(formData, '/tasks', 'analysis_profile_not_found')
  }

  const frameTimestamps = normalizeFrameTimestamps(
    String(formData.get('frameTimestamps') ?? '1,3,8'),
  )

  updateTaskPreset({
    presetId,
    name,
    keywordText: String(formData.get('keywordText') ?? '').trim(),
    approvedCountTarget:
      Number.parseInt(String(formData.get('approvedCountTarget') ?? '20'), 10) || 20,
    collectedCountLimit:
      Number.parseInt(String(formData.get('collectedCountLimit') ?? '100'), 10) || 100,
    maxDurationSeconds:
      Number.parseInt(String(formData.get('maxDurationSeconds') ?? '25'), 10) || 25,
    frameTimestamps: frameTimestamps.length > 0 ? frameTimestamps : [1, 3, 8],
    aiProviderMode: (String(formData.get('aiProviderMode') ?? 'off') ||
      'off') as TaskPreset['aiProviderMode'],
    captureComments: formData.get('captureComments') === 'on',
    commentsLimit: Number.parseInt(String(formData.get('commentsLimit') ?? '3'), 10) || 3,
    analysisProfileId,
  })

  revalidateCorePages()
  redirect(`/tasks?presetUpdated=1&presetName=${encodeURIComponent(name)}`)
}

export async function hideTaskPresetAction(formData: FormData) {
  const presetId = String(formData.get('presetId') ?? '').trim()
  if (!presetId) {
    return redirectActionError(formData, '/tasks', 'missing_preset_id')
  }

  if (!getTaskPresetById(presetId)) {
    return redirectActionError(formData, '/tasks', 'preset_not_found')
  }

  hideTaskPreset(presetId)
  revalidateCorePages()
}

export async function createAnalysisProfileAction(formData: FormData) {
  const name = String(formData.get('name') ?? '').trim()
  if (!name) {
    return redirectActionError(formData, '/tasks', 'missing_analysis_profile_name')
  }

  createAnalysisProfile({
    name,
    description: String(formData.get('description') ?? '').trim(),
    promptInstructions: String(formData.get('promptInstructions') ?? '').trim(),
    jsonSchemaHint: String(formData.get('jsonSchemaHint') ?? '').trim(),
    acceptanceNotes: String(formData.get('acceptanceNotes') ?? '').trim(),
  })

  revalidateCorePages()
  redirect(`/tasks?analysisProfileSaved=1&analysisProfileName=${encodeURIComponent(name)}`)
}

export async function updateAnalysisProfileAction(formData: FormData) {
  const analysisProfileId = String(formData.get('analysisProfileId') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()

  if (!analysisProfileId) {
    return redirectActionError(formData, '/tasks', 'missing_analysis_profile_id')
  }
  if (!name) {
    return redirectActionError(formData, '/tasks', 'missing_analysis_profile_name')
  }
  if (!getAnalysisProfileById(analysisProfileId)) {
    return redirectActionError(formData, '/tasks', 'analysis_profile_not_found')
  }

  updateAnalysisProfile({
    analysisProfileId,
    name,
    description: String(formData.get('description') ?? '').trim(),
    promptInstructions: String(formData.get('promptInstructions') ?? '').trim(),
    jsonSchemaHint: String(formData.get('jsonSchemaHint') ?? '').trim(),
    acceptanceNotes: String(formData.get('acceptanceNotes') ?? '').trim(),
  })

  revalidateCorePages()
  redirect(`/tasks?analysisProfileUpdated=1&analysisProfileName=${encodeURIComponent(name)}`)
}

export async function hideAnalysisProfileAction(formData: FormData) {
  const analysisProfileId = String(formData.get('analysisProfileId') ?? '').trim()
  if (!analysisProfileId) {
    return redirectActionError(formData, '/tasks', 'missing_analysis_profile_id')
  }
  if (!getAnalysisProfileById(analysisProfileId)) {
    return redirectActionError(formData, '/tasks', 'analysis_profile_not_found')
  }

  hideAnalysisProfile(analysisProfileId)
  revalidateCorePages()
}

export async function hideSourcingTaskAction(formData: FormData) {
  const sourcingTaskId = String(formData.get('sourcingTaskId') ?? '').trim()
  const taskName = String(formData.get('taskName') ?? '').trim()

  if (!sourcingTaskId) {
    return redirectActionError(formData, '/tasks', 'missing_task_id')
  }

  if (!getSourcingTaskById(sourcingTaskId)) {
    return redirectActionError(formData, '/tasks', 'task_not_found')
  }

  setSourcingTaskUiVisibility({
    sourcingTaskId,
    hiddenInUi: true,
  })

  revalidateCorePages()
  const query = taskName ? `?taskHidden=1&taskName=${encodeURIComponent(taskName)}` : '?taskHidden=1'
  redirect(`/tasks${query}`)
}

export async function startCrawlSessionAction(formData: FormData) {
  const presetId = String(formData.get('presetId') ?? '').trim()
  const sessionId = String(formData.get('sessionId') ?? '').trim() || getActiveSessionProfile()?.id || ''
  const keywordOverride = String(formData.get('keywordText') ?? '').trim()
  const explicitAnalysisProfileId = String(formData.get('analysisProfileId') ?? '').trim() || null

  const preset = presetId ? getTaskPresetById(presetId) : null
  if (presetId && !preset) {
    return redirectActionError(formData, '/tasks', 'preset_not_found')
  }
  if (explicitAnalysisProfileId && !getAnalysisProfileById(explicitAnalysisProfileId)) {
    return redirectActionError(formData, '/tasks', 'analysis_profile_not_found')
  }

  const keywordText = keywordOverride || preset?.keywordText || ''

  if (!sessionId) {
    return redirectActionError(formData, '/tasks', 'start_missing_session')
  }

  if (!keywordText) {
    return redirectActionError(formData, '/tasks', 'start_missing_keyword')
  }

  let session = getSessionProfileById(sessionId)
  if (!session) {
    return redirectActionError(formData, '/tasks', 'session_not_found')
  }

  if (session && sessionNeedsAttention(session.loginState)) {
    session = await refreshSessionBrowserStateInline(sessionId, keywordText)
  }

  if (!session) {
    return redirectActionError(formData, '/tasks', 'session_not_found')
  }

  if (session && sessionNeedsAttention(session.loginState)) {
    revalidateCorePages()
    redirect(`/tasks?runBlocked=1&sessionState=${encodeURIComponent(session.loginState)}`)
  }

  const approvedCountTarget = preset?.approvedCountTarget ?? 20
  const collectedCountLimit = preset?.collectedCountLimit ?? 100
  const resolvedAnalysisProfile = resolveEffectiveAnalysisProfile(
    explicitAnalysisProfileId ?? preset?.analysisProfileId ?? null,
  )

  const sourcingTaskId = createSourcingTask({
    sessionProfileId: sessionId,
    presetId: preset?.id ?? null,
    keywordText,
    approvedCountTarget,
    collectedCountLimit,
    analysisProfileId: resolvedAnalysisProfile.snapshot.id,
    analysisProfileName: resolvedAnalysisProfile.snapshot.name,
    analysisProfileSnapshotJson: resolvedAnalysisProfile.snapshotJson,
  })

  const crawlSessionId = createCrawlSession({
    sourcingTaskId,
    sessionProfileId: sessionId,
    presetId: preset?.id ?? null,
    keywordText,
    approvedCountTarget,
    collectedCountLimit,
    maxDurationSeconds: preset?.maxDurationSeconds ?? 25,
    sourceContext: 'keyword_player',
    analysisProfileId: resolvedAnalysisProfile.snapshot.id,
    analysisProfileName: resolvedAnalysisProfile.snapshot.name,
    analysisProfileSnapshotJson: resolvedAnalysisProfile.snapshotJson,
  })

  try {
    spawnDetachedTsx('scripts/crawl-runner.ts', [crawlSessionId])
  } catch (error) {
    updateCrawlWorkerLaunchFailure(crawlSessionId, error, 'scripts/crawl-runner.ts')
    revalidateCorePages()
    redirect(`/tasks?crawlSessionId=${encodeURIComponent(crawlSessionId)}`)
  }

  revalidateCorePages()
  redirect(`/tasks?runStarted=1&crawlSessionId=${encodeURIComponent(crawlSessionId)}`)
}

export async function continueSourcingTaskAction(formData: FormData) {
  const sourcingTaskId = String(formData.get('sourcingTaskId') ?? '').trim()
  if (!sourcingTaskId) {
    return redirectActionError(formData, '/tasks', 'missing_task_id')
  }

  const sourcingTask = getSourcingTaskById(sourcingTaskId)
  if (!sourcingTask) {
    return redirectActionError(formData, '/tasks', 'task_not_found')
  }

  if (!sourcingTask.sessionProfileId) {
    return redirectActionError(formData, '/tasks', 'task_missing_session')
  }

  if (
    sourcingTask.status === 'completed' ||
    sourcingTask.status === 'approval_target_reached' ||
    sourcingTask.approvedCount >= sourcingTask.approvedCountTarget
  ) {
    return redirectActionError(formData, '/tasks', 'task_already_complete')
  }

  let session = getSessionProfileById(sourcingTask.sessionProfileId)
  if (!session) {
    return redirectActionError(formData, '/tasks', 'session_not_found')
  }

  if (session && sessionNeedsAttention(session.loginState)) {
    session = await refreshSessionBrowserStateInline(sourcingTask.sessionProfileId, sourcingTask.keywordText)
  }

  if (!session) {
    return redirectActionError(formData, '/tasks', 'session_not_found')
  }

  if (session && sessionNeedsAttention(session.loginState)) {
    revalidateCorePages()
    redirect(`/tasks?runBlocked=1&sessionState=${encodeURIComponent(session.loginState)}`)
  }

  const preset = sourcingTask.presetId ? getTaskPresetById(sourcingTask.presetId) : null
  const resolvedAnalysisProfile = resolveEffectiveAnalysisProfile(
    sourcingTask.analysisProfileId,
    sourcingTask.analysisProfileSnapshotJson,
  )
  let continuationTask = sourcingTask

  if (sourcingTask.status === 'collected_limit_reached') {
    const additionalCollectedLimit = Math.max(10, preset?.collectedCountLimit ?? 100)
    const extendedTask = extendSourcingTaskCollectedLimit({
      sourcingTaskId: sourcingTask.id,
      additionalCollectedLimit,
      progressNote: `Continuation requested. Expanded collected limit by ${additionalCollectedLimit}.`,
    })

    if (!extendedTask) {
      return redirectActionError(formData, '/tasks', 'continue_failed')
    }

    continuationTask = extendedTask
  } else if (!(sourcingTask.status === 'active' && sourcingTask.retryNeededCount > 0)) {
    return redirectActionError(formData, '/tasks', 'continue_failed')
  }

  const crawlSessionId = createCrawlSession({
    sourcingTaskId: continuationTask.id,
    sessionProfileId: continuationTask.sessionProfileId,
    presetId: continuationTask.presetId,
    keywordText: continuationTask.keywordText,
    approvedCountTarget: continuationTask.approvedCountTarget,
    collectedCountLimit: continuationTask.collectedCountLimit,
    maxDurationSeconds: preset?.maxDurationSeconds ?? 25,
    sourceContext: 'keyword_player',
    analysisProfileId: resolvedAnalysisProfile.snapshot.id,
    analysisProfileName: resolvedAnalysisProfile.snapshot.name,
    analysisProfileSnapshotJson: resolvedAnalysisProfile.snapshotJson,
  })

  try {
    spawnDetachedTsx('scripts/crawl-runner.ts', [crawlSessionId])
  } catch (error) {
    updateCrawlWorkerLaunchFailure(crawlSessionId, error, 'scripts/crawl-runner.ts')
    revalidateCorePages()
    redirect(`/tasks?crawlSessionId=${encodeURIComponent(crawlSessionId)}`)
  }

  revalidateCorePages()
  redirect(`/tasks?runStarted=1&crawlSessionId=${encodeURIComponent(crawlSessionId)}`)
}

export async function saveAnalysisEvaluationAction(formData: FormData) {
  const videoId = String(formData.get('videoId') ?? '').trim()
  const evaluationStatus = String(formData.get('evaluationStatus') ?? '').trim() as AnalysisEvaluationStatus
  const reviewerNote = String(formData.get('reviewerNote') ?? '').trim() || null

  if (!videoId || !['accepted', 'rejected', 'uncertain'].includes(evaluationStatus)) {
    return redirectActionError(formData, '/videos', 'evaluation_invalid_submission')
  }

  saveAnalysisEvaluation({
    candidateId: String(formData.get('candidateId') ?? '').trim() || null,
    videoId,
    evaluationStatus,
    reviewerNote,
  })

  revalidatePath('/videos')
  revalidateCorePages()
}

function getReadySessionForMetricRefresh() {
  const activeSession = getActiveSessionProfile()
  if (activeSession?.loginState === 'ready') {
    return activeSession
  }

  return listSessionProfiles().find((session) => session.loginState === 'ready') ?? null
}

function normalizeMetricRefreshSourceUrl(value: string | null | undefined) {
  if (!value?.trim()) {
    return null
  }

  try {
    const url = new URL(value.trim())
    if (!['http:', 'https:'].includes(url.protocol)) {
      return null
    }

    return url.toString()
  } catch {
    return null
  }
}

export async function refreshVideoMetricsAction(
  formData: FormData,
  deps: MetricRefreshActionDeps = defaultMetricRefreshActionDeps,
) {
  const videoId = String(formData.get('videoId') ?? '').trim()
  if (!videoId) {
    return redirectActionError(formData, '/videos', 'metric_refresh_missing_video')
  }

  const target = getVideoRefreshTarget(videoId)
  if (!target) {
    return redirectActionError(formData, '/videos', 'metric_refresh_missing_video')
  }

  const sourceUrl = normalizeMetricRefreshSourceUrl(target.sourceUrl)
  if (!sourceUrl) {
    return redirectActionError(formData, '/videos', 'metric_refresh_missing_source_url')
  }

  const session = getReadySessionForMetricRefresh()
  if (!session) {
    return redirectActionError(formData, '/videos', 'metric_refresh_missing_session')
  }

  const busyRun = findBusyCrawlSessionForSession(session.id)
  if (busyRun) {
    return redirectActionError(formData, '/videos', 'metric_refresh_session_busy')
  }

  let refreshPage: MetricRefreshPage | null = null
  let metricRefreshError: Extract<ActionErrorCode, 'metric_refresh_no_metrics' | 'metric_refresh_failed'> | null = null

  try {
    const sessionBrowser = await withActionTimeout(
      deps.launchSessionBrowser({
        sessionProfile: session,
        initialUrl: 'https://www.tiktok.com/',
        forceNavigateToInitialUrl: false,
      }),
      15000,
      'Metric refresh browser attach',
    )
    refreshPage = await withActionTimeout(sessionBrowser.context.newPage(), 5000, 'Metric refresh page creation')
    await withActionTimeout(
      refreshPage.goto(sourceUrl, { waitUntil: 'domcontentloaded', timeout: 15000 }),
      17000,
      'Metric refresh page open',
    )
    const metrics = await withActionTimeout(
      extractTikTokVisibleMetricsWithRetry(refreshPage, deps, deps.metricExtractionTimeoutMs ?? 12000),
      (deps.metricExtractionTimeoutMs ?? 12000) + 2000,
      'Metric refresh DOM extraction',
    )

    if (!shouldPersistMetricRefreshSnapshot(metrics)) {
      metricRefreshError = 'metric_refresh_no_metrics'
    } else {
      createMetricRefreshSnapshot({
        videoId: target.videoId,
        url: metrics.url ?? sourceUrl,
        likeCount: metrics.likeCount,
        commentCount: metrics.commentCount,
        favoriteCount: metrics.favoriteCount,
        accessState: 'active',
        statusReason: 'Metric refresh completed from visible TikTok DOM.',
      })
    }
  } catch (error) {
    console.error('Metric refresh failed.', error)
    metricRefreshError = 'metric_refresh_failed'
  } finally {
    if (refreshPage && !refreshPage.isClosed()) {
      try {
        await refreshPage.close()
      } catch {
        // The temporary page may already be gone if the user closed it manually.
      }
    }
  }

  if (metricRefreshError) {
    return redirectActionError(formData, '/videos', metricRefreshError)
  }

  safeRevalidatePath('/videos')
  redirect(resolveActionReturnPath(formData, '/videos'))
}

export async function createMonitoredAccountAction(formData: FormData) {
  const handle = String(formData.get('handle') ?? '').trim()
  if (!handle) {
    return redirectActionError(formData, '/accounts', 'missing_account_handle')
  }

  createMonitoredAccount({
    handle,
    displayName: String(formData.get('displayName') ?? '').trim(),
    notes: String(formData.get('notes') ?? '').trim(),
  })

  revalidatePath('/')
  revalidatePath('/accounts')
}

export async function updateRuntimeSettingsAction(formData: FormData) {
  const scope = String(formData.get('scope') ?? '').trim()

  if (scope === 'ocr') {
    updateRuntimeSettings({
      ocr_command: String(formData.get('ocrCommand') ?? '').trim(),
      ocr_language: String(formData.get('ocrLanguage') ?? '').trim() || 'eng',
    })
  }

  if (scope === 'local_ai') {
    const secretUpdate = resolveSecretSettingUpdate(
      String(formData.get('apiKey') ?? ''),
      formData.get('clearApiKey') === 'on',
    )

    updateRuntimeSettings({
      local_ai_label: String(formData.get('label') ?? '').trim(),
      local_ai_endpoint: String(formData.get('endpoint') ?? '').trim(),
      local_ai_model: String(formData.get('model') ?? '').trim(),
      ...(secretUpdate.shouldUpdate ? { local_ai_api_key: secretUpdate.value } : {}),
    })
  }

  if (scope === 'cloud_ai') {
    const secretUpdate = resolveSecretSettingUpdate(
      String(formData.get('apiKey') ?? ''),
      formData.get('clearApiKey') === 'on',
    )

    updateRuntimeSettings({
      cloud_ai_label: String(formData.get('label') ?? '').trim(),
      cloud_ai_endpoint: String(formData.get('endpoint') ?? '').trim(),
      cloud_ai_model: String(formData.get('model') ?? '').trim(),
      ...(secretUpdate.shouldUpdate ? { cloud_ai_api_key: secretUpdate.value } : {}),
    })
  }

  revalidateCorePages()
}
