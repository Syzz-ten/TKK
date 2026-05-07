import type { CrawlSession, SourcingTask } from '@/lib/types'

const ACTIVE_RUN_STATUSES = new Set([
  'queued',
  'launching_browser',
  'awaiting_manual_capture',
  'awaiting_manual_login',
  'running',
])

const MANUAL_ACTION_RUN_STATUSES = new Set([
  'awaiting_manual_capture',
  'awaiting_manual_login',
])

const ACTIONABLE_PAUSED_EVENT_TYPES = new Set([
  'evidence_gate_blocked',
  'ai_provider_unavailable',
  'ai_analysis_timeout',
  'ai_response_invalid',
  'awaiting_manual_capture',
  'awaiting_manual_login',
  'candidate_retry_needed',
  'runBlocked',
  'run_blocked',
])

const HISTORICAL_EXCEPTION_EVENT_TYPES = new Set([
  'attach_failed',
  'enrichment_session_lost',
  'ownership_blocked',
  'advance_failed',
])

const PAUSED_ACTIONABLE_KEYWORDS = [
  'manual',
  'login',
  'continue',
  'retry',
  'review',
  'resume',
  'blocked',
  '等待',
  '人工',
  '继续',
  '补刷',
  '登录',
  '重试',
  '复核',
]

const PAUSED_HISTORICAL_KEYWORDS = [
  'attach failed',
  'enrichment session lost',
  'ownership conflict',
  'historical',
  'stale',
  'old',
  'obsolete',
  '过旧',
  '历史',
  '异常',
  '失效',
  '旧',
  '失败残留',
]

const RECENT_PAUSED_HOURS = 12

export type TasksWorkbenchFocusState =
  | 'requested_run'
  | 'requested_run_missing'
  | 'active_run'
  | 'active_task_empty'
  | 'recent_completed_run'
  | 'empty_workbench'

export type EffectivePausedState = 'paused_actionable' | 'paused_historical_exception'

export interface WorkbenchRunSignals {
  latestEventType: string | null
  latestAuditableEventType: string | null
  latestEventCreatedAt: string | null
  latestAuditableEventCreatedAt: string | null
  hasManualActionEvent: boolean
  hasBlockingEvent: boolean
}

export interface ClassifyPausedRunStateInput {
  crawlSession: Pick<CrawlSession, 'id' | 'status' | 'progressNote' | 'lastErrorText' | 'createdAt'>
  sourcingTask: Pick<SourcingTask, 'id' | 'status' | 'createdAt'> | null
  isHidden: boolean
  latestEventType: string | null
  latestEventCreatedAt: string | null
  hasManualActionEvent?: boolean
  hasBlockingEvent?: boolean
  nowIso: string
}

export interface ClassifyPausedRunStateResult {
  effectivePausedState: EffectivePausedState
  reasonCode: string
  reasonText: string
}

export interface ResolveTasksWorkbenchFocusInput {
  requestedCrawlSessionId: string | null
  visibleCrawlSessions: Array<Pick<CrawlSession, 'id' | 'sourcingTaskId' | 'status' | 'createdAt' | 'progressNote' | 'lastErrorText'>>
  visibleSourcingTasks: Array<Pick<SourcingTask, 'id' | 'status' | 'createdAt'>>
  runSignalsById?: Record<string, WorkbenchRunSignals | undefined>
  nowIso: string
}

export interface ResolveTasksWorkbenchFocusResult {
  focusState: TasksWorkbenchFocusState
  focusedCrawlSessionId: string | null
  focusedSourcingTaskId: string | null
  missingRequestedRun: boolean
  focusReason: string
  focusBadge: string
  pausedDisposition: ClassifyPausedRunStateResult | null
}

function parseTime(value: string | null | undefined) {
  if (!value) {
    return Number.NaN
  }

  return Date.parse(value)
}

function diffHours(laterIso: string, earlierIso: string | null | undefined) {
  const later = parseTime(laterIso)
  const earlier = parseTime(earlierIso)
  if (Number.isNaN(later) || Number.isNaN(earlier)) {
    return Number.POSITIVE_INFINITY
  }

  return (later - earlier) / (1000 * 60 * 60)
}

function includesAnyKeyword(value: string | null | undefined, keywords: string[]) {
  if (!value) {
    return false
  }

  const normalized = value.toLowerCase()
  return keywords.some((keyword) => normalized.includes(keyword.toLowerCase()))
}

function getRunSignals(
  runSignalsById: Record<string, WorkbenchRunSignals | undefined> | undefined,
  crawlSessionId: string,
): WorkbenchRunSignals {
  return (
    runSignalsById?.[crawlSessionId] ?? {
      latestEventType: null,
      latestAuditableEventType: null,
      latestEventCreatedAt: null,
      latestAuditableEventCreatedAt: null,
      hasManualActionEvent: false,
      hasBlockingEvent: false,
    }
  )
}

export function classifyPausedRunState(
  input: ClassifyPausedRunStateInput,
): ClassifyPausedRunStateResult {
  const taskIsActive = input.sourcingTask?.status === 'active'
  const createdHoursAgo = diffHours(input.nowIso, input.crawlSession.createdAt)
  const latestEventHoursAgo = diffHours(input.nowIso, input.latestEventCreatedAt)
  const isRecent = Math.min(createdHoursAgo, latestEventHoursAgo) <= RECENT_PAUSED_HOURS
  const hasActionableStatus = MANUAL_ACTION_RUN_STATUSES.has(input.crawlSession.status)
  const hasActionableEvent =
    (input.latestEventType !== null && ACTIONABLE_PAUSED_EVENT_TYPES.has(input.latestEventType)) ||
    input.hasManualActionEvent === true
  const hasHistoricalEvent =
    (input.latestEventType !== null && HISTORICAL_EXCEPTION_EVENT_TYPES.has(input.latestEventType)) ||
    input.hasBlockingEvent === true
  const hasActionableText =
    includesAnyKeyword(input.crawlSession.progressNote, PAUSED_ACTIONABLE_KEYWORDS) ||
    includesAnyKeyword(input.crawlSession.lastErrorText, PAUSED_ACTIONABLE_KEYWORDS)
  const hasHistoricalText =
    includesAnyKeyword(input.crawlSession.progressNote, PAUSED_HISTORICAL_KEYWORDS) ||
    includesAnyKeyword(input.crawlSession.lastErrorText, PAUSED_HISTORICAL_KEYWORDS)

  if (!input.isHidden && taskIsActive && isRecent && (hasActionableStatus || hasActionableEvent || hasActionableText)) {
    return {
      effectivePausedState: 'paused_actionable',
      reasonCode: hasActionableEvent
        ? 'active_task_waiting_operator_event'
        : hasActionableText
          ? 'active_task_waiting_operator_note'
          : 'active_task_recent_paused',
      reasonText: 'Paused run is still tied to an active visible task and is waiting for operator action.',
    }
  }

  if (input.isHidden) {
    return {
      effectivePausedState: 'paused_historical_exception',
      reasonCode: 'hidden_paused_run',
      reasonText: 'Paused run is hidden from the operator workbench.',
    }
  }

  if (!taskIsActive) {
    return {
      effectivePausedState: 'paused_historical_exception',
      reasonCode: 'task_not_active',
      reasonText: 'Paused run belongs to a task that is no longer active.',
    }
  }

  if (!isRecent) {
    return {
      effectivePausedState: 'paused_historical_exception',
      reasonCode: 'stale_paused_run',
      reasonText: 'Paused run is older than the active operator window and should not steal focus.',
    }
  }

  if (hasHistoricalEvent || hasHistoricalText) {
    return {
      effectivePausedState: 'paused_historical_exception',
      reasonCode: hasHistoricalEvent ? 'historical_exception_event' : 'historical_exception_text',
      reasonText: 'Paused run only reflects an older exception trail and is not the current operator focus.',
    }
  }

  return {
    effectivePausedState: 'paused_historical_exception',
    reasonCode: 'paused_without_actionable_signal',
    reasonText: 'Paused run does not carry a current actionable operator signal.',
  }
}

function compareNewestCreatedAt(
  left: Pick<CrawlSession, 'createdAt'>,
  right: Pick<CrawlSession, 'createdAt'>,
) {
  return right.createdAt.localeCompare(left.createdAt)
}

export function resolveTasksWorkbenchFocus(
  input: ResolveTasksWorkbenchFocusInput,
): ResolveTasksWorkbenchFocusResult {
  const runById = new Map(input.visibleCrawlSessions.map((run) => [run.id, run]))
  const taskById = new Map(input.visibleSourcingTasks.map((task) => [task.id, task]))

  if (input.requestedCrawlSessionId) {
    const requestedRun = runById.get(input.requestedCrawlSessionId) ?? null
    if (!requestedRun) {
      return {
        focusState: 'requested_run_missing',
        focusedCrawlSessionId: null,
        focusedSourcingTaskId: null,
        missingRequestedRun: true,
        focusReason: `Requested crawlSessionId=${input.requestedCrawlSessionId} is missing or hidden.`,
        focusBadge: 'Requested run missing',
        pausedDisposition: null,
      }
    }

    const pausedDisposition =
      requestedRun.status === 'paused'
        ? classifyPausedRunState({
            crawlSession: requestedRun,
            sourcingTask: requestedRun.sourcingTaskId ? taskById.get(requestedRun.sourcingTaskId) ?? null : null,
            isHidden: false,
            nowIso: input.nowIso,
            ...getRunSignals(input.runSignalsById, requestedRun.id),
          })
        : null

    return {
      focusState: 'requested_run',
      focusedCrawlSessionId: requestedRun.id,
      focusedSourcingTaskId: requestedRun.sourcingTaskId ?? null,
      missingRequestedRun: false,
      focusReason: `Focus is pinned to requested crawlSessionId=${requestedRun.id}.`,
      focusBadge: 'Requested run',
      pausedDisposition,
    }
  }

  const actionableRuns = input.visibleCrawlSessions.filter((run) => {
    if (ACTIVE_RUN_STATUSES.has(run.status)) {
      return true
    }
    if (run.status !== 'paused') {
      return false
    }
    const disposition = classifyPausedRunState({
      crawlSession: run,
      sourcingTask: run.sourcingTaskId ? taskById.get(run.sourcingTaskId) ?? null : null,
      isHidden: false,
      nowIso: input.nowIso,
      ...getRunSignals(input.runSignalsById, run.id),
    })
    return disposition.effectivePausedState === 'paused_actionable'
  })

  const activeRun = actionableRuns.slice().sort(compareNewestCreatedAt)[0] ?? null
  if (activeRun) {
    return {
      focusState: 'active_run',
      focusedCrawlSessionId: activeRun.id,
      focusedSourcingTaskId: activeRun.sourcingTaskId ?? null,
      missingRequestedRun: false,
      focusReason: activeRun.status === 'paused'
        ? `Selected actionable paused run ${activeRun.id} because it still belongs to an active visible task.`
        : `Selected active visible run ${activeRun.id} with status=${activeRun.status}.`,
      focusBadge: activeRun.status === 'paused' ? 'Actionable paused run' : 'Active run',
      pausedDisposition:
        activeRun.status === 'paused'
          ? classifyPausedRunState({
              crawlSession: activeRun,
              sourcingTask: activeRun.sourcingTaskId ? taskById.get(activeRun.sourcingTaskId) ?? null : null,
              isHidden: false,
              nowIso: input.nowIso,
              ...getRunSignals(input.runSignalsById, activeRun.id),
            })
          : null,
    }
  }

  const activeTasks = input.visibleSourcingTasks
    .filter((task) => task.status === 'active')
    .slice()
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))

  for (const task of activeTasks) {
    const latestVisibleRun = input.visibleCrawlSessions
      .filter((run) => run.sourcingTaskId === task.id && run.status !== 'failed')
      .slice()
      .sort(compareNewestCreatedAt)[0]

    if (latestVisibleRun) {
      return {
        focusState: 'active_run',
        focusedCrawlSessionId: latestVisibleRun.id,
        focusedSourcingTaskId: task.id,
        missingRequestedRun: false,
        focusReason: `Selected latest visible run ${latestVisibleRun.id} for active sourcing task ${task.id}.`,
        focusBadge: 'Active task run',
        pausedDisposition:
          latestVisibleRun.status === 'paused'
            ? classifyPausedRunState({
                crawlSession: latestVisibleRun,
                sourcingTask: task,
                isHidden: false,
                nowIso: input.nowIso,
                ...getRunSignals(input.runSignalsById, latestVisibleRun.id),
              })
            : null,
      }
    }

    return {
      focusState: 'active_task_empty',
      focusedCrawlSessionId: null,
      focusedSourcingTaskId: task.id,
      missingRequestedRun: false,
      focusReason: `Active sourcing task ${task.id} has no visible crawl run to focus.`,
      focusBadge: 'Active task only',
      pausedDisposition: null,
    }
  }

  const recentCompletedRun = input.visibleCrawlSessions
    .filter((run) => run.status === 'completed')
    .slice()
    .sort(compareNewestCreatedAt)[0]

  if (recentCompletedRun) {
    return {
      focusState: 'recent_completed_run',
      focusedCrawlSessionId: recentCompletedRun.id,
      focusedSourcingTaskId: recentCompletedRun.sourcingTaskId ?? null,
      missingRequestedRun: false,
      focusReason: `No active run was available, so the workbench fell back to the most recent completed visible run ${recentCompletedRun.id}.`,
      focusBadge: 'Recent completed run',
      pausedDisposition: null,
    }
  }

  return {
    focusState: 'empty_workbench',
    focusedCrawlSessionId: null,
    focusedSourcingTaskId: null,
    missingRequestedRun: false,
    focusReason: 'No visible active or completed run is available for the workbench.',
    focusBadge: 'Empty workbench',
    pausedDisposition: null,
  }
}
