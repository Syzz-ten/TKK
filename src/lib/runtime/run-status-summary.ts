import type { CrawlSession, CrawlSessionEvent, SourcingTask } from '@/lib/types'

export const runtimeTrackedEventTypes = [
  'browser_attached',
  'entered_playback_page',
  'waiting_for_video_stability',
  'video_playback_recovery_attempted',
  'video_playback_recovered',
  'video_playback_unrecovered',
  'video_stability_passed',
  'candidate_recorded',
  'duplicate_video_skipped',
  'queued_candidate',
  'evidence_capture_started',
  'captured_frames',
  'ocr_completed',
  'ocr_failed',
  'ocr_skipped',
  'analysis_started',
  'analysis_completed',
  'analysis_failed',
  'candidate_ready_for_review',
  'candidate_triaged_out',
  'candidate_retry_needed',
  'advance_requested',
  'advanced_video',
  'ownership_blocked',
  'enrichment_session_lost',
  'attach_failed',
  'runBlocked',
  'run_blocked',
  'ai_provider_unavailable',
  'ai_analysis_timeout',
  'ai_response_invalid',
  'evidence_gate_blocked',
  'enrichment_started',
  'completed',
] as const

export type RuntimeTrackedEventType = (typeof runtimeTrackedEventTypes)[number]

export interface CrawlSessionEventCount {
  eventType: string
  count: number
  latestMessage: string | null
  latestCreatedAt: string | null
}

export interface RuntimeMilestones {
  browserAttached: number
  enteredPlaybackPage: number
  waitingForVideoStability: number
  videoPlaybackRecoveryAttempted: number
  videoPlaybackRecovered: number
  videoPlaybackUnrecovered: number
  videoStabilityPassed: number
  candidateRecorded: number
  duplicateVideoSkipped: number
  queuedCandidate: number
  evidenceCaptureStarted: number
  capturedFrames: number
  ocrCompleted: number
  ocrFailed: number
  ocrSkipped: number
  analysisStarted: number
  analysisCompleted: number
  analysisFailed: number
  candidateReadyForReview: number
  candidateTriagedOut: number
  candidateRetryNeeded: number
  advanceRequested: number
  advancedVideo: number
  ownershipBlocked: number
  enrichmentSessionLost: number
  attachFailed: number
  runBlocked: number
  aiProviderUnavailable: number
  aiAnalysisTimeout: number
  aiResponseInvalid: number
  evidenceGateBlocked: number
  enrichmentStarted: number
  completed: number
}

export interface RuntimeIssueFlag {
  code:
    | 'waiting_for_video_stability'
    | 'video_playback_unrecovered'
    | 'ownership_blocked'
    | 'attach_failed'
    | 'analysis_failed_fetch_failed'
    | 'analysis_failed'
    | 'enrichment_session_lost'
    | 'run_blocked'
    | 'ai_provider_unavailable'
    | 'ai_analysis_timeout'
    | 'ai_response_invalid'
    | 'evidence_gate_blocked'
    | 'last_error'
  severity: 'info' | 'warning' | 'danger'
  message: string
  detail: string | null
}

export interface RunStatusSummary {
  currentStage:
    | 'queued'
    | 'launching_browser'
    | 'awaiting_manual_login'
    | 'awaiting_manual_capture'
    | 'running'
    | 'paused'
    | 'browser_attached'
    | 'entering_playback'
    | 'playback_entered'
    | 'waiting_for_video_stability'
    | 'video_stability_passed'
    | 'candidate_recorded'
    | 'evidence_capture'
    | 'ocr'
    | 'analysis'
    | 'candidate_state'
    | 'advance_requested'
    | 'collecting'
    | 'enriching'
    | 'completed'
    | 'blocked'
    | 'failed'
    | 'unknown'
  currentAction: string
  waitingReason: string | null
  blockingReason: string | null
  healthLevel: 'ok' | 'info' | 'warning' | 'danger'
  milestoneFlags: {
    browserAttached: boolean
    enteredPlaybackPage: boolean
    passedVideoStabilityGate: boolean
    candidateRecorded: boolean
    evidenceCaptured: boolean
    ocrFinished: boolean
    analysisFinished: boolean
    candidateFinalized: boolean
    advanceRequested: boolean
    queuedCandidate: boolean
    advancedVideo: boolean
    ownershipBlocked: boolean
    attachFailed: boolean
    runBlocked: boolean
  }
  issueFlags: RuntimeIssueFlag[]
  milestones: RuntimeMilestones
}

const emptyMilestones: RuntimeMilestones = {
  browserAttached: 0,
  enteredPlaybackPage: 0,
  waitingForVideoStability: 0,
  videoPlaybackRecoveryAttempted: 0,
  videoPlaybackRecovered: 0,
  videoPlaybackUnrecovered: 0,
  videoStabilityPassed: 0,
  candidateRecorded: 0,
  duplicateVideoSkipped: 0,
  queuedCandidate: 0,
  evidenceCaptureStarted: 0,
  capturedFrames: 0,
  ocrCompleted: 0,
  ocrFailed: 0,
  ocrSkipped: 0,
  analysisStarted: 0,
  analysisCompleted: 0,
  analysisFailed: 0,
  candidateReadyForReview: 0,
  candidateTriagedOut: 0,
  candidateRetryNeeded: 0,
  advanceRequested: 0,
  advancedVideo: 0,
  ownershipBlocked: 0,
  enrichmentSessionLost: 0,
  attachFailed: 0,
  runBlocked: 0,
  aiProviderUnavailable: 0,
  aiAnalysisTimeout: 0,
  aiResponseInvalid: 0,
  evidenceGateBlocked: 0,
  enrichmentStarted: 0,
  completed: 0,
}

function getCount(eventCounts: CrawlSessionEventCount[], eventType: string) {
  return eventCounts.find((eventCount) => eventCount.eventType === eventType)?.count ?? 0
}

function getLatestMessage(eventCounts: CrawlSessionEventCount[], eventType: string) {
  return eventCounts.find((eventCount) => eventCount.eventType === eventType)?.latestMessage ?? null
}

export function buildRuntimeMilestones(eventCounts: CrawlSessionEventCount[]): RuntimeMilestones {
  return {
    browserAttached: getCount(eventCounts, 'browser_attached'),
    enteredPlaybackPage: getCount(eventCounts, 'entered_playback_page'),
    waitingForVideoStability: getCount(eventCounts, 'waiting_for_video_stability'),
    videoPlaybackRecoveryAttempted: getCount(eventCounts, 'video_playback_recovery_attempted'),
    videoPlaybackRecovered: getCount(eventCounts, 'video_playback_recovered'),
    videoPlaybackUnrecovered: getCount(eventCounts, 'video_playback_unrecovered'),
    videoStabilityPassed: getCount(eventCounts, 'video_stability_passed'),
    candidateRecorded: getCount(eventCounts, 'candidate_recorded'),
    duplicateVideoSkipped: getCount(eventCounts, 'duplicate_video_skipped'),
    queuedCandidate: getCount(eventCounts, 'queued_candidate'),
    evidenceCaptureStarted: getCount(eventCounts, 'evidence_capture_started'),
    capturedFrames: getCount(eventCounts, 'captured_frames'),
    ocrCompleted: getCount(eventCounts, 'ocr_completed'),
    ocrFailed: getCount(eventCounts, 'ocr_failed'),
    ocrSkipped: getCount(eventCounts, 'ocr_skipped'),
    analysisStarted: getCount(eventCounts, 'analysis_started'),
    analysisCompleted: getCount(eventCounts, 'analysis_completed'),
    analysisFailed: getCount(eventCounts, 'analysis_failed'),
    candidateReadyForReview: getCount(eventCounts, 'candidate_ready_for_review'),
    candidateTriagedOut: getCount(eventCounts, 'candidate_triaged_out'),
    candidateRetryNeeded: getCount(eventCounts, 'candidate_retry_needed'),
    advanceRequested: getCount(eventCounts, 'advance_requested'),
    advancedVideo: getCount(eventCounts, 'advanced_video'),
    ownershipBlocked: getCount(eventCounts, 'ownership_blocked'),
    enrichmentSessionLost: getCount(eventCounts, 'enrichment_session_lost'),
    attachFailed: getCount(eventCounts, 'attach_failed'),
    runBlocked: getCount(eventCounts, 'runBlocked') + getCount(eventCounts, 'run_blocked'),
    aiProviderUnavailable: getCount(eventCounts, 'ai_provider_unavailable'),
    aiAnalysisTimeout: getCount(eventCounts, 'ai_analysis_timeout'),
    aiResponseInvalid: getCount(eventCounts, 'ai_response_invalid'),
    evidenceGateBlocked: getCount(eventCounts, 'evidence_gate_blocked'),
    enrichmentStarted: getCount(eventCounts, 'enrichment_started'),
    completed: getCount(eventCounts, 'completed'),
  }
}

function getLatestEvent(recentEvents: CrawlSessionEvent[]) {
  return recentEvents.at(-1) ?? null
}

function getStatusDrivenStage(crawlSession: CrawlSession): RunStatusSummary['currentStage'] {
  switch (crawlSession.status) {
    case 'queued':
      return 'queued'
    case 'launching_browser':
      return 'launching_browser'
    case 'awaiting_manual_login':
      return 'awaiting_manual_login'
    case 'awaiting_manual_capture':
      return 'awaiting_manual_capture'
    case 'running':
      return 'running'
    case 'paused':
      return 'paused'
    case 'completed':
      return 'completed'
    case 'failed':
      return 'failed'
    default:
      return 'unknown'
  }
}

function getEventDrivenStage(eventType: string | null): RunStatusSummary['currentStage'] | null {
  if (!eventType) {
    return null
  }

  if (eventType === 'waiting_for_video_stability') {
    return 'waiting_for_video_stability'
  }
  if (eventType === 'video_stability_passed') {
    return 'video_stability_passed'
  }
  if (eventType === 'candidate_recorded') {
    return 'candidate_recorded'
  }
  if (eventType === 'duplicate_video_skipped') {
    return 'collecting'
  }
  if (eventType === 'evidence_capture_started' || eventType === 'captured_frames') {
    return 'evidence_capture'
  }
  if (eventType === 'ocr_completed' || eventType === 'ocr_failed' || eventType === 'ocr_skipped') {
    return 'ocr'
  }
  if (
    eventType === 'analysis_started' ||
    eventType === 'analysis_completed' ||
    eventType === 'analysis_failed' ||
    eventType === 'ai_provider_unavailable' ||
    eventType === 'ai_analysis_timeout' ||
    eventType === 'ai_response_invalid' ||
    eventType === 'evidence_gate_blocked'
  ) {
    return 'analysis'
  }
  if (
    eventType === 'candidate_ready_for_review' ||
    eventType === 'candidate_triaged_out' ||
    eventType === 'candidate_retry_needed'
  ) {
    return 'candidate_state'
  }
  if (eventType === 'advance_requested') {
    return 'advance_requested'
  }
  if (eventType === 'advanced_video') {
    return 'collecting'
  }
  if (eventType === 'enrichment_started') {
    return 'enriching'
  }
  if (eventType === 'entered_playback_page') {
    return 'playback_entered'
  }
  if (eventType === 'browser_attached') {
    return 'browser_attached'
  }

  return null
}

function buildIssueFlags(input: {
  crawlSession: CrawlSession
  eventCounts: CrawlSessionEventCount[]
  milestones: RuntimeMilestones
}) {
  const { crawlSession, eventCounts, milestones } = input
  const issues: RuntimeIssueFlag[] = []

  if (milestones.waitingForVideoStability > 0 && crawlSession.status !== 'completed') {
    issues.push({
      code: 'waiting_for_video_stability',
      severity: 'info',
      message: '正在等待视频稳定，不是卡死。',
      detail: getLatestMessage(eventCounts, 'waiting_for_video_stability'),
    })
  }

  if (milestones.videoPlaybackUnrecovered > 0) {
    issues.push({
      code: 'video_playback_unrecovered',
      severity: 'danger',
      message: '视频播放未恢复，run 已暂停。',
      detail: getLatestMessage(eventCounts, 'video_playback_unrecovered'),
    })
  }

  if (milestones.ownershipBlocked > 0) {
    issues.push({
      code: 'ownership_blocked',
      severity: 'danger',
      message: '多窗口或活动页归属冲突，run 已阻塞。',
      detail: getLatestMessage(eventCounts, 'ownership_blocked'),
    })
  }

  if (milestones.attachFailed > 0) {
    issues.push({
      code: 'attach_failed',
      severity: 'danger',
      message: '浏览器接管失败。',
      detail: getLatestMessage(eventCounts, 'attach_failed'),
    })
  }

  const analysisFailureMessage = getLatestMessage(eventCounts, 'analysis_failed')
  if (milestones.analysisFailed > 0) {
    issues.push({
      code: analysisFailureMessage?.toLowerCase().includes('fetch failed')
        ? 'analysis_failed_fetch_failed'
        : 'analysis_failed',
      severity: 'warning',
      message: analysisFailureMessage?.toLowerCase().includes('fetch failed')
        ? 'AI provider/config/network 不可用或不可达。'
        : 'AI 分析阶段出现失败。',
      detail: analysisFailureMessage,
    })
  }

  if (milestones.aiProviderUnavailable > 0) {
    issues.push({
      code: 'ai_provider_unavailable',
      severity: 'danger',
      message: '默认真人模式要求 AI，但 AI provider 当前不可用。',
      detail: getLatestMessage(eventCounts, 'ai_provider_unavailable'),
    })
  }

  if (milestones.aiAnalysisTimeout > 0) {
    issues.push({
      code: 'ai_analysis_timeout',
      severity: 'danger',
      message: '默认真人模式的 AI 分析超时，run 已暂停。',
      detail: getLatestMessage(eventCounts, 'ai_analysis_timeout'),
    })
  }

  if (milestones.aiResponseInvalid > 0) {
    issues.push({
      code: 'ai_response_invalid',
      severity: 'danger',
      message: 'AI 返回不可解析或结构不符合要求，run 已暂停。',
      detail: getLatestMessage(eventCounts, 'ai_response_invalid'),
    })
  }

  if (milestones.evidenceGateBlocked > 0) {
    issues.push({
      code: 'evidence_gate_blocked',
      severity: 'danger',
      message: '当前视频证据门槛未通过，系统不会继续刷下一条。',
      detail: getLatestMessage(eventCounts, 'evidence_gate_blocked'),
    })
  }

  if (milestones.enrichmentSessionLost > 0) {
    issues.push({
      code: 'enrichment_session_lost',
      severity: 'danger',
      message: '富化阶段浏览器上下文丢失。',
      detail: getLatestMessage(eventCounts, 'enrichment_session_lost'),
    })
  }

  if (milestones.runBlocked > 0) {
    issues.push({
      code: 'run_blocked',
      severity: 'danger',
      message: '会话未 ready，任务没有真正启动。',
      detail: getLatestMessage(eventCounts, 'runBlocked') ?? getLatestMessage(eventCounts, 'run_blocked'),
    })
  }

  if (crawlSession.lastErrorText) {
    issues.push({
      code: 'last_error',
      severity: 'danger',
      message: 'run 记录了错误。',
      detail: crawlSession.lastErrorText,
    })
  }

  return issues
}

export function buildRunStatusSummary(input: {
  crawlSession: CrawlSession
  sourcingTask: SourcingTask | null
  recentEvents: CrawlSessionEvent[]
  eventCounts: CrawlSessionEventCount[]
  milestones?: RuntimeMilestones
}): RunStatusSummary {
  const milestones = input.milestones ?? buildRuntimeMilestones(input.eventCounts)
  const latestEvent = getLatestEvent(input.recentEvents)
  const issueFlags = buildIssueFlags({
    crawlSession: input.crawlSession,
    eventCounts: input.eventCounts,
    milestones,
  })
  const blockingIssue = issueFlags.find((issue) => issue.severity === 'danger') ?? null
  const warningIssue = issueFlags.find((issue) => issue.severity === 'warning') ?? null
  const statusDrivenStage = getStatusDrivenStage(input.crawlSession)
  const eventDrivenStage = getEventDrivenStage(latestEvent?.eventType ?? null)

  const milestoneFlags = {
    browserAttached: milestones.browserAttached > 0,
    enteredPlaybackPage: milestones.enteredPlaybackPage > 0,
    passedVideoStabilityGate:
      milestones.videoStabilityPassed > 0 ||
      milestones.duplicateVideoSkipped > 0 ||
      milestones.queuedCandidate > 0 ||
      milestones.advancedVideo > 0,
    candidateRecorded: milestones.candidateRecorded > 0,
    evidenceCaptured: milestones.capturedFrames > 0,
    ocrFinished: milestones.ocrCompleted + milestones.ocrFailed + milestones.ocrSkipped > 0,
    analysisFinished: milestones.analysisCompleted + milestones.analysisFailed > 0,
    candidateFinalized:
      milestones.candidateReadyForReview + milestones.candidateTriagedOut + milestones.candidateRetryNeeded > 0,
    advanceRequested: milestones.advanceRequested > 0,
    queuedCandidate: milestones.queuedCandidate > 0,
    advancedVideo: milestones.advancedVideo > 0,
    ownershipBlocked: milestones.ownershipBlocked > 0,
    attachFailed: milestones.attachFailed > 0,
    runBlocked: milestones.runBlocked > 0,
  }

  if (input.crawlSession.status === 'failed') {
    return {
      currentStage: 'failed',
      currentAction: latestEvent?.message ?? input.crawlSession.progressNote ?? 'Run failed.',
      waitingReason: null,
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? input.crawlSession.lastErrorText ?? null,
      healthLevel: 'danger',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (input.crawlSession.status === 'completed') {
    return {
      currentStage: 'completed',
      currentAction: input.crawlSession.progressNote ?? latestEvent?.message ?? 'Run completed.',
      waitingReason: null,
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? input.crawlSession.lastErrorText ?? null,
      healthLevel: blockingIssue ? 'danger' : warningIssue ? 'warning' : 'ok',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (input.crawlSession.status === 'awaiting_manual_login') {
    return {
      currentStage: 'awaiting_manual_login',
      currentAction: latestEvent?.message ?? input.crawlSession.progressNote ?? 'Waiting for manual login.',
      waitingReason: '当前会话需要人工登录后才能继续。',
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
      healthLevel: blockingIssue ? 'danger' : 'warning',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (input.crawlSession.status === 'awaiting_manual_capture') {
    return {
      currentStage: 'awaiting_manual_capture',
      currentAction: latestEvent?.message ?? input.crawlSession.progressNote ?? 'Waiting for manual capture.',
      waitingReason: '当前步骤等待人工确认或补充操作。',
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
      healthLevel: blockingIssue ? 'danger' : 'warning',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (input.crawlSession.status === 'paused') {
    return {
      currentStage: 'paused',
      currentAction: latestEvent?.message ?? input.crawlSession.progressNote ?? 'Run paused.',
      waitingReason: null,
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? input.crawlSession.lastErrorText ?? null,
      healthLevel: blockingIssue ? 'danger' : warningIssue ? 'warning' : 'info',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (latestEvent?.eventType === 'waiting_for_video_stability' && input.crawlSession.status === 'running') {
    return {
      currentStage: 'waiting_for_video_stability',
      currentAction: latestEvent.message,
      waitingReason: '正在等待视频稳定，不是卡死。',
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
      healthLevel: blockingIssue ? 'danger' : warningIssue ? 'warning' : 'info',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (eventDrivenStage) {
    return {
      currentStage: eventDrivenStage,
      currentAction: latestEvent?.message ?? input.crawlSession.progressNote ?? 'Run is active.',
      waitingReason: null,
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
      healthLevel: blockingIssue ? 'danger' : warningIssue ? 'warning' : 'info',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (milestones.enrichmentStarted > 0) {
    return {
      currentStage: 'enriching',
      currentAction: latestEvent?.message ?? 'Enrichment is running.',
      waitingReason: null,
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
      healthLevel: blockingIssue ? 'danger' : warningIssue ? 'warning' : 'info',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (milestones.duplicateVideoSkipped > 0 || milestones.queuedCandidate > 0 || milestones.advancedVideo > 0) {
    return {
      currentStage: 'collecting',
      currentAction: latestEvent?.message ?? 'Collecting candidates.',
      waitingReason: null,
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
      healthLevel: blockingIssue ? 'danger' : warningIssue ? 'warning' : 'ok',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (milestones.enteredPlaybackPage > 0) {
    return {
      currentStage: 'playback_entered',
      currentAction: latestEvent?.message ?? 'Playback page entered.',
      waitingReason: null,
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
      healthLevel: blockingIssue ? 'danger' : 'info',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  if (milestones.browserAttached > 0) {
    return {
      currentStage: 'browser_attached',
      currentAction: latestEvent?.message ?? 'Browser control established.',
      waitingReason: null,
      blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
      healthLevel: blockingIssue ? 'danger' : 'info',
      milestoneFlags,
      issueFlags,
      milestones,
    }
  }

  return {
    currentStage: statusDrivenStage,
    currentAction: latestEvent?.message ?? input.crawlSession.progressNote ?? 'Waiting for worker events.',
    waitingReason: null,
    blockingReason: blockingIssue?.detail ?? blockingIssue?.message ?? null,
    healthLevel: blockingIssue ? 'danger' : warningIssue ? 'warning' : 'info',
    milestoneFlags,
    issueFlags,
    milestones: milestones ?? emptyMilestones,
  }
}
