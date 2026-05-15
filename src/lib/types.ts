export type SessionBrowserEngine = 'chromium' | 'chrome' | 'msedge'
export type AiProviderMode = 'off' | 'local' | 'cloud'
export type AiAnalysisStatus = 'completed' | 'failed' | 'skipped'
export type VideoAccessState =
  | 'active'
  | 'not_found'
  | 'removed'
  | 'private_or_unavailable'
  | 'access_failed'
  | 'login_required'
  | 'rate_limited'
  | 'skipped_by_duration'

export type TagGroup = 'evidence' | 'manual' | 'system'
export type SessionLoginState =
  | 'unknown'
  | 'checking'
  | 'ready'
  | 'login_required'
  | 'login_blocked'
  | 'expired'
  | 'restricted'
  | 'rate_limited'
  | 'uncertain'
export type SessionLoginStateDetail =
  | 'unknown'
  | 'state_checking'
  | 'search_ready'
  | 'playback_ready'
  | 'attach_failed'
  | 'login_required'
  | 'login_blocked'
  | 'rate_limited'
  | 'restricted'
  | 'page_not_stable'
  | 'navigation_error'
  | 'uncertain'
export type AnalysisEvaluationStatus = 'accepted' | 'rejected' | 'uncertain'
export type FrameCaptureScope = 'video_frame' | 'page_context'
export type FrameCaptureStatus =
  | 'success'
  | 'success_with_fallback'
  | 'blocked_by_overlay'
  | 'page_not_stable'
  | 'region_not_found'
  | 'failed'
export type CandidateWorkflowState =
  | 'seen'
  | 'queued'
  | 'triaged_out'
  | 'enriching'
  | 'ready_for_review'
  | 'approved'
  | 'rejected'
  | 'retry_needed'
export type SourcingTaskStatus =
  | 'draft'
  | 'active'
  | 'approval_target_reached'
  | 'collected_limit_reached'
  | 'completed'
  | 'failed'
export type CrawlSessionStatus =
  | 'draft'
  | 'queued'
  | 'launching_browser'
  | 'awaiting_manual_login'
  | 'awaiting_manual_capture'
  | 'running'
  | 'paused'
  | 'completed'
  | 'failed'

export interface SessionProfile {
  id: string
  name: string
  platformUsername: string | null
  browserEngine: SessionBrowserEngine
  profileDirName: string
  notes: string | null
  isActive: boolean
  loginState: SessionLoginState
  loginStateDetail: SessionLoginStateDetail | null
  loginStateMessage: string | null
  loginStateCheckedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AnalysisProfileSnapshot {
  id: string
  name: string
  description: string
  promptInstructions: string
  jsonSchemaHint: string
  acceptanceNotes: string
  isDefault: boolean
}

export interface AnalysisProfile extends AnalysisProfileSnapshot {
  hiddenInUi: boolean
  createdAt: string
  updatedAt: string
}

export interface TaskPreset {
  id: string
  name: string
  keywordText: string
  approvedCountTarget: number
  collectedCountLimit: number
  maxDurationSeconds: number
  frameTimestamps: number[]
  aiProviderMode: AiProviderMode
  captureComments: boolean
  commentsLimit: number
  analysisProfileId: string | null
  analysisProfileName: string | null
  createdAt: string
  updatedAt: string
}

export interface MonitoredAccount {
  id: string
  handle: string
  displayName: string | null
  monitoringStatus: string
  notes: string | null
  createdAt: string
}

export interface SourcingTask {
  id: string
  name: string
  sessionProfileId: string | null
  presetId: string | null
  sessionProfileName: string | null
  presetName: string | null
  analysisProfileId: string | null
  analysisProfileName: string | null
  analysisProfileSnapshotJson: string | null
  keywordText: string
  approvedCountTarget: number
  collectedCountLimit: number
  collectedCount: number
  queuedCount: number
  triagedOutCount: number
  enrichingCount: number
  readyForReviewCount: number
  approvedCount: number
  rejectedCount: number
  retryNeededCount: number
  status: SourcingTaskStatus
  progressNote: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface CrawlSession {
  id: string
  sourcingTaskId: string | null
  sourcingTaskName: string | null
  sessionProfileId: string | null
  presetId: string | null
  sessionProfileName: string | null
  presetName: string | null
  analysisProfileId: string | null
  analysisProfileName: string | null
  analysisProfileSnapshotJson: string | null
  keywordText: string
  approvedCountTarget: number
  collectedCountLimit: number
  collectedCount: number
  approvedCount: number
  maxDurationSeconds: number
  seenTotalCount: number
  discoveredUniqueCount: number
  duplicatesCount: number
  skippedDurationCount: number
  inaccessibleCount: number
  status: CrawlSessionStatus
  sourceContext: string
  progressNote: string | null
  lastErrorText: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
}

export type CrawlSessionEventData = Record<string, unknown>

export interface CrawlSessionEvent {
  id: string
  crawlSessionId: string
  eventType: string
  message: string
  eventData: CrawlSessionEventData | null
  eventDataJson: string | null
  createdAt: string
}

export interface VideoRecord {
  id: string
  platformVideoId: string
  url: string
  authorHandle: string | null
  authorAccountId: string | null
  caption: string | null
  durationSeconds: number | null
  publishTimestamp: string | null
  firstSeenAt: string
  lastSeenAt: string
  lastAccessState: VideoAccessState
  createdAt: string
  updatedAt: string
}

export interface SourcingTaskCandidate {
  id: string
  sourcingTaskId: string
  videoId: string
  latestCrawlSessionId: string | null
  lastSnapshotId: string | null
  workflowState: CandidateWorkflowState
  stateReason: string | null
  lastSeenAt: string
  createdAt: string
  updatedAt: string
}

export interface VideoSnapshot {
  id: string
  videoId: string
  crawlSessionId: string | null
  snapshotTimestamp: string
  viewCount: number | null
  likeCount: number | null
  commentCount: number | null
  favoriteCount: number | null
  shareCount: number | null
  accessState: VideoAccessState
  statusReason: string | null
  url: string | null
}

export interface FrameCapture {
  id: string
  videoId: string
  snapshotId: string | null
  captureScope: FrameCaptureScope
  frameIndex: number
  requestedSecond: number
  imagePath: string | null
  captureStatus: FrameCaptureStatus
  overlayText: string
  captureMethod: string | null
  captureFailureReason: string | null
  createdAt: string
}

export interface ReviewFrameCapture {
  captureScope: FrameCaptureScope
  frameIndex: number
  requestedSecond: number
  imagePath: string | null
  captureStatus: FrameCaptureStatus
  overlayText: string
  captureMethod: string | null
  captureFailureReason: string | null
}

export interface FocusedRunEvidenceAnchor {
  eventType: string
  createdAt: string
  platformVideoId: string
  candidateId: string
  snapshotId: string
}

export interface FocusedRunEvidenceSelection {
  crawlSessionId: string
  status: 'no_data' | 'empty_payload' | 'image_missing' | 'analysis_failed' | 'ready'
  selectionReason: string
  anchor: FocusedRunEvidenceAnchor | null
  frameCaptures: ReviewFrameCapture[]
  pageContextCapture: ReviewFrameCapture | null
  aiAnalysis: AiAnalysisRecord | null
  candidate: SourcingTaskCandidate | null
}

export interface AiAnalysisRecord {
  id: string
  videoId: string
  snapshotId: string | null
  providerMode: Exclude<AiProviderMode, 'off'>
  providerLabel: string | null
  analysisStatus: AiAnalysisStatus
  analysisProfileId: string | null
  analysisProfileName: string | null
  analysisProfileSnapshotJson: string | null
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
  createdAt: string
}

export interface AnalysisEvaluationRecord {
  id: string
  videoId: string
  snapshotId: string | null
  aiAnalysisId: string | null
  keywordContext: string | null
  providerMode: Exclude<AiProviderMode, 'off'> | null
  providerLabel: string | null
  evaluationStatus: AnalysisEvaluationStatus
  reviewerNote: string | null
  createdAt: string
}

export interface ManualTag {
  id: string
  videoId: string
  tagName: string
  tagGroup: TagGroup
  notes: string | null
  createdAt: string
}

export interface ReviewVideoRow extends VideoRecord {
  latestSnapshot: VideoSnapshot | null
  previousSnapshot: VideoSnapshot | null
  evidenceTags: string[]
  manualTags: string[]
  systemTags: string[]
  latestFrameTexts: string[]
  latestFrameCaptures: ReviewFrameCapture[]
  latestPageContextCapture: ReviewFrameCapture | null
  latestAiAnalysis: AiAnalysisRecord | null
  latestEvaluation: AnalysisEvaluationRecord | null
  latestTaskCandidate: SourcingTaskCandidate | null
}

export interface DashboardSummary {
  totalSessions: number
  totalPresets: number
  totalVideos: number
  totalSnapshots: number
  totalMonitoredAccounts: number
  totalCrawlSessions: number
  totalSourcingTasks: number
}

export interface DashboardData {
  summary: DashboardSummary
  activeSession: SessionProfile | null
  presets: TaskPreset[]
  monitoredAccounts: MonitoredAccount[]
  crawlSessions: CrawlSession[]
  videos: ReviewVideoRow[]
  sourcingTasks: SourcingTask[]
}

