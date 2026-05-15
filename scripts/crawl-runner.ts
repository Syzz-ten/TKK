import { mkdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

import { ensureScriptEnvLoaded } from './load-env'
import {
  BrowserAttachTimeoutError,
  buildRemoteBrowserAttachFailureStateSummary,
} from '../src/lib/browser/attach-diagnostics'
import {
  BrowserPageOwnershipError,
  type BrowserPageOwnershipState,
  inspectContextPageOwnership,
  launchSessionBrowser,
} from '../src/lib/browser/launch'
import { buildTikTokSearchUrl } from '../src/lib/browser/paths'
import {
  buildBacklogRecoveryExecutionPlan,
  buildBacklogRecoveryResultPlan,
  buildEnrichmentSessionLostSummary,
  getEnrichmentSessionAvailability,
  isEnrichmentSessionLostError,
  type EnrichmentSessionLossCode,
} from '../src/lib/crawl/enrichment-lifecycle'
import {
  buildPerVideoEventData,
  processPerVideoEvidence,
} from '../src/lib/crawl/per-video-evidence'
import { applyLiveLoopEvidenceGate } from '../src/lib/crawl/live-loop-evidence-gate'
import { planDuplicateVideoEncounter } from '../src/lib/crawl/continuation-deduplication'
import {
  appendCrawlSessionEvent,
  createRunOwnedEvidenceSnapshotForCandidate,
  findTaskCandidateForSourcingTaskPlatformVideo,
  getCrawlSessionById,
  getSessionProfileById,
  getSourcingTaskById,
  getTaskPresetById,
  listEvidenceBacklogCandidatesForSourcingTask,
  recordVideoEncounter,
  updateCrawlSessionStatus,
  updateSessionProfileLoginState,
  updateSourcingTaskStatus,
  updateTaskCandidateWorkflowState,
} from '../src/lib/repository'
import { enterTikTokPlaybackFromSearch, isLikelyTikTokSearchPage } from '../src/lib/tiktok/enter-playback'
import {
  assessTikTokPlaybackStability,
  collectTikTokSessionStateSample,
  inferTikTokSessionState,
  resolvePersistedTikTokSessionState,
} from '../src/lib/tiktok/session-state'
import {
  attemptTikTokPlaybackRecovery,
  createPlaybackRecoveryState,
  didPlaybackRecover,
  getPlaybackRecoveryDecision,
  MAX_PLAYBACK_RECOVERY_ATTEMPTS,
  markPlaybackRecoveryAttempt,
  updatePlaybackRecoveryState,
} from '../src/lib/tiktok/playback-recovery'
import { extractCurrentTikTokVideo } from '../src/lib/tiktok/extract-current-video'
import {
  advanceToNextTikTokVideo,
  formatAdvanceFailureMessage,
  getAdvanceRetryDelayMs,
} from '../src/lib/tiktok/player-navigation'
import type { AnalysisProfileSnapshot } from '../src/lib/types'

ensureScriptEnvLoaded()

function parseAnalysisProfileSnapshot(snapshotJson: string | null | undefined): AnalysisProfileSnapshot | null {
  if (!snapshotJson) {
    return null
  }

  try {
    const parsed = JSON.parse(snapshotJson) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    if (typeof parsed.id !== 'string' || typeof parsed.name !== 'string') {
      return null
    }

    return {
      id: parsed.id,
      name: parsed.name,
      description: typeof parsed.description === 'string' ? parsed.description : '',
      promptInstructions:
        typeof parsed.promptInstructions === 'string' ? parsed.promptInstructions : '',
      jsonSchemaHint: typeof parsed.jsonSchemaHint === 'string' ? parsed.jsonSchemaHint : '',
      acceptanceNotes: typeof parsed.acceptanceNotes === 'string' ? parsed.acceptanceNotes : '',
      isDefault: parsed.isDefault === true,
    }
  } catch {
    return null
  }
}

function buildAdvanceSuccessMessage(previousVideoId: string, method: string | null, nextVideoId: string | null) {
  return `Advanced from ${previousVideoId} using ${method ?? 'unknown-method'}. Next visible video: ${nextVideoId ?? 'unknown'}.`
}

function sanitizeDiagnosticSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'state'
}

async function captureRunDiagnosticScreenshot(page: import('playwright-core').Page, crawlSessionId: string, label: string) {
  const safeLabel = sanitizeDiagnosticSegment(label)
  const fileName = `${new Date().toISOString().replace(/[:.]/g, '-')}-${safeLabel}.png`
  const relativePath = `.data/run-diagnostics/${crawlSessionId}/${fileName}`
  const absolutePath = join(process.cwd(), relativePath)

  try {
    mkdirSync(dirname(absolutePath), { recursive: true })
    await page.screenshot({ path: absolutePath, type: 'png', animations: 'disabled' })
    return {
      imagePath: relative(process.cwd(), absolutePath).replace(/\\/g, '/'),
      status: 'success_with_fallback',
      failureReason: null,
    }
  } catch (error) {
    return {
      imagePath: null,
      status: 'failed',
      failureReason: error instanceof Error ? error.message : 'Unknown diagnostic screenshot failure.',
    }
  }
}

function getCollectionStopReason(task: ReturnType<typeof getSourcingTaskById>) {
  if (!task) {
    return null
  }

  if (task.approvedCount >= task.approvedCountTarget) {
    return 'approved_target' as const
  }

  if (task.collectedCount >= task.collectedCountLimit) {
    return 'collected_limit' as const
  }

  return null
}

function buildOwnershipBlockedMessage(ownership: BrowserPageOwnershipState) {
  const candidateUrls =
    ownership.candidatePageIndexes
      .map((index) => ownership.pageUrls[index])
      .filter(Boolean)
      .join(' ; ') || ownership.pageUrls.filter(Boolean).join(' ; ') || 'none'

  return `${ownership.message} Active candidates: ${candidateUrls}.`
}

function buildPlaybackStabilityMessage(reason: ReturnType<typeof assessTikTokPlaybackStability>['reason'], platformVideoId: string | null) {
  const target = platformVideoId ? `video ${platformVideoId}` : 'the current playback slot'

  switch (reason) {
    case 'playback_not_ready':
      return `Waiting for ${target} because the page is not yet in a reusable TikTok playback context.`
    case 'video_id_missing':
      return `Waiting for ${target} because TikTok has not exposed a stable video id yet.`
    case 'page_not_complete':
      return `Waiting for ${target} because the playback page is still loading.`
    case 'blocking_overlay':
      return `Waiting for ${target} because an overlay or dialog is blocking playback interaction.`
    case 'video_element_missing':
      return `Waiting for ${target} because the playback video element is not visible yet.`
    case 'video_not_buffered':
      return `Waiting for ${target} because the video frame has not buffered enough to begin processing.`
    case 'video_paused':
      return `Waiting for ${target} because the video element is paused. The runner will resample before attempting playback recovery.`
    case 'video_time_stalled':
      return `Waiting for ${target} because playback time is not advancing. The runner will resample before attempting playback recovery.`
    case 'ready':
      return `Playback for ${target} is stable and ready.`
    default:
      return `Waiting for ${target} to stabilize before advancing.`
  }
}

function buildVideoPlaybackUnrecoveredMessage(
  reason: 'video_paused' | 'video_time_stalled',
  platformVideoId: string,
) {
  const cause =
    reason === 'video_paused'
      ? 'the video stayed paused'
      : 'the video playback time did not advance'
  return `Video playback did not recover for ${platformVideoId}: ${cause} after bounded play-button/video-center click attempts.`
}


function shouldMarkSessionAsReady(detail: string | null | undefined) {
  return detail === 'search_ready' || detail === 'playback_ready'
}

function isBlockingRunState(state: string) {
  return state === 'login_required' || state === 'login_blocked' || state === 'expired' || state === 'rate_limited' || state === 'restricted'
}

function getBrowserConnectionState(page: Awaited<ReturnType<typeof launchSessionBrowser>>['page']) {
  try {
    const browser = page.context().browser()
    return browser ? browser.isConnected() : null
  } catch {
    return false
  }
}

function getCurrentEnrichmentAvailability(page: Awaited<ReturnType<typeof launchSessionBrowser>>['page']) {
  return getEnrichmentSessionAvailability({
    pageClosed: page.isClosed(),
    browserConnected: getBrowserConnectionState(page),
  })
}

function resolveEnrichmentSessionLoss(input: {
  page: Awaited<ReturnType<typeof launchSessionBrowser>>['page']
  failureDetail: string | null
}) {
  const availability = getCurrentEnrichmentAvailability(input.page)

  return {
    code: availability.code ?? ('context_closed_error' satisfies EnrichmentSessionLossCode),
    detail: availability.message ?? input.failureDetail,
  }
}

async function recoverEnrichmentControlPage(input: {
  crawlSessionId: string
  sessionProfile: NonNullable<ReturnType<typeof getSessionProfileById>>
  keywordText: string
  platformVideoId?: string | null
  processedCount: number
  remainingQueuedCount: number
  failureCode: EnrichmentSessionLossCode
  failureDetail: string | null
}) {
  const { crawlSessionId, sessionProfile } = input
  const targetLabel = input.platformVideoId ? `candidate ${input.platformVideoId}` : 'queued backlog'
  const initialUrl = buildTikTokSearchUrl(input.keywordText)

  appendCrawlSessionEvent(
    crawlSessionId,
    'enrichment_recovery_started',
    `Enrichment lost browser control while handling ${targetLabel} (${input.failureCode}). Reopening the saved session to continue queued backlog processing.`,
  )

  try {
    const recoveredBrowser = await launchSessionBrowser({
      sessionProfile,
      initialUrl,
      forceNavigateToInitialUrl: true,
    })

    appendCrawlSessionEvent(
      crawlSessionId,
      'enrichment_session_recovered',
      `Recovered enrichment browser control via ${recoveredBrowser.launchMode} on port ${recoveredBrowser.remoteDebuggingPort} using ${recoveredBrowser.attachSource}; ownership=${recoveredBrowser.ownershipEvidence}.`,
    )

    return {
      ok: true as const,
      page: recoveredBrowser.page,
      summary: null,
    }
  } catch (error) {
    const recoveryFailureDetail =
      error instanceof BrowserAttachTimeoutError
        ? buildRemoteBrowserAttachFailureStateSummary(error.diagnostics).crawlSession.lastErrorText
        : error instanceof Error
          ? error.message
          : 'Unknown browser recovery failure.'
    const summary = buildEnrichmentSessionLostSummary({
      stage: input.platformVideoId ? 'during_candidate' : 'before_start',
      code: input.failureCode,
      platformVideoId: input.platformVideoId,
      processedCount: input.processedCount,
      remainingQueuedCount: input.remainingQueuedCount,
      failureDetail: `${input.failureDetail ?? 'Browser control was lost during enrichment.'} Recovery failed: ${recoveryFailureDetail}`,
    })

    appendCrawlSessionEvent(crawlSessionId, 'enrichment_recovery_failed', summary.eventMessage)

    return {
      ok: false as const,
      page: null,
      summary,
    }
  }
}

async function enrichQueuedCandidates(input: {
  crawlSessionId: string
  sourcingTaskId: string
  page: Awaited<ReturnType<typeof launchSessionBrowser>>['page']
  sessionProfile: NonNullable<ReturnType<typeof getSessionProfileById>>
  keywordText: string
  preset: ReturnType<typeof getTaskPresetById>
  analysisProfile: AnalysisProfileSnapshot | null
  phaseLabel?: 'resume_backlog' | 'post_collection'
}) {
  const { crawlSessionId, sourcingTaskId, sessionProfile, keywordText, preset, analysisProfile } = input
  const backlogCandidates = listEvidenceBacklogCandidatesForSourcingTask(sourcingTaskId, 200)
  if (backlogCandidates.length === 0) {
    appendCrawlSessionEvent(crawlSessionId, 'enrichment_skipped', 'No retry-needed or queued candidates were waiting for enrichment.')
    return {
      outcome: 'completed' as const,
      message: null,
      page: input.page,
    }
  }

  let controllerPage = input.page
  const initialAvailability = getCurrentEnrichmentAvailability(controllerPage)
  const initialRecoveryPlan = buildBacklogRecoveryExecutionPlan({
    queuedBacklogCount: backlogCandidates.length,
    availability: initialAvailability,
  })

  if (initialRecoveryPlan.attemptContextRecoveryBeforeBacklog) {
    const recovered = await recoverEnrichmentControlPage({
      crawlSessionId,
      sessionProfile,
      keywordText,
      processedCount: 0,
      remainingQueuedCount: backlogCandidates.length,
      failureCode: initialAvailability.code as EnrichmentSessionLossCode,
      failureDetail: initialAvailability.message,
    })

    if (!recovered.ok) {
      const resultPlan = buildBacklogRecoveryResultPlan({
        queuedBacklogCount: backlogCandidates.length,
        processedCount: 0,
        remainingQueuedCount: backlogCandidates.length,
        stage: 'before_start',
        recovered: false,
      })

      if (!resultPlan.emitEnrichmentSessionLost) {
        throw new Error('Backlog recovery failure must emit enrichment_session_lost before start.')
      }

      appendCrawlSessionEvent(crawlSessionId, 'enrichment_session_lost', recovered.summary.eventMessage)
      return {
        outcome: 'session_lost' as const,
        message: recovered.summary.runProgressNote,
        page: input.page,
      }
    }

    controllerPage = recovered.page
  }

  appendCrawlSessionEvent(
    crawlSessionId,
    'enrichment_started',
    input.phaseLabel === 'resume_backlog'
      ? `Resuming retry-needed/queued backlog first. Starting sequential enrichment for ${backlogCandidates.length} backlog candidates on a dedicated enrichment page.`
      : `Starting sequential enrichment for ${backlogCandidates.length} retry-needed/queued backlog candidates on a dedicated enrichment page.`,
  )

  const frameTimestamps = preset?.frameTimestamps?.length ? preset.frameTimestamps : [1, 3, 8]
  let processedCount = 0

  for (let index = 0; index < backlogCandidates.length; index += 1) {
    const entry = backlogCandidates[index]
    const latestTask = getSourcingTaskById(sourcingTaskId)
    if (!latestTask) {
      break
    }

    if (latestTask.approvedCount >= latestTask.approvedCountTarget) {
      appendCrawlSessionEvent(
        crawlSessionId,
        'enrichment_stopped',
        `Approval target already reached at ${latestTask.approvedCount}/${latestTask.approvedCountTarget}. Leaving remaining backlog untouched.`,
      )
      break
    }

    updateTaskCandidateWorkflowState({
      candidateId: entry.candidate.id,
      workflowState: 'enriching',
      stateReason:
        entry.candidate.workflowState === 'retry_needed'
          ? 'Recovery enrichment started for retry-needed candidate.'
          : 'Sequential enrichment started.',
      latestCrawlSessionId: crawlSessionId,
      lastSnapshotId: entry.candidate.lastSnapshotId,
    })
    if (entry.candidate.workflowState === 'retry_needed') {
      appendCrawlSessionEvent(
        crawlSessionId,
        'candidate_retry_recovery_started',
        `Retry-needed candidate ${entry.platformVideoId} is being reprocessed from backlog before new collection.`,
        buildPerVideoEventData(
          {
            platformVideoId: entry.platformVideoId,
            candidateId: entry.candidate.id,
            snapshotId: entry.candidate.lastSnapshotId ?? '',
            sourcePhase: input.phaseLabel ?? 'post_collection',
          },
          {
            workflowState: 'retry_needed',
          },
        ),
      )
    }

    let candidateProcessed = false
    while (!candidateProcessed) {
      try {
        const availabilityBeforeCandidate = getCurrentEnrichmentAvailability(controllerPage)
        if (!availabilityBeforeCandidate.ok) {
          const recovered = await recoverEnrichmentControlPage({
            crawlSessionId,
            sessionProfile,
            keywordText,
            platformVideoId: entry.platformVideoId,
            processedCount,
            remainingQueuedCount: backlogCandidates.length - index,
            failureCode: availabilityBeforeCandidate.code as EnrichmentSessionLossCode,
            failureDetail: availabilityBeforeCandidate.message,
          })

          if (!recovered.ok) {
            const resultPlan = buildBacklogRecoveryResultPlan({
              queuedBacklogCount: backlogCandidates.length,
              processedCount,
              remainingQueuedCount: backlogCandidates.length - index,
              stage: 'during_candidate',
              recovered: false,
            })

            updateTaskCandidateWorkflowState({
              candidateId: entry.candidate.id,
              workflowState: resultPlan.inFlightCandidateState ?? 'retry_needed',
              stateReason: recovered.summary.candidateStateReason,
              latestCrawlSessionId: crawlSessionId,
              lastSnapshotId: entry.candidate.lastSnapshotId,
            })
            if (resultPlan.emitEnrichmentSessionLost) {
              appendCrawlSessionEvent(crawlSessionId, 'enrichment_session_lost', recovered.summary.eventMessage)
            }
            return {
              outcome: 'session_lost' as const,
              message: recovered.summary.runProgressNote,
              page: controllerPage,
            }
          }

          controllerPage = recovered.page
        }

        const enrichmentPage = await controllerPage.context().newPage()
        try {
          await enrichmentPage.goto(entry.url, { waitUntil: 'domcontentloaded' })
          await enrichmentPage.waitForTimeout(1200)

          const currentVideo = await extractCurrentTikTokVideo(enrichmentPage)
          if (!currentVideo.platformVideoId || !currentVideo.url) {
            throw new Error('The candidate page did not expose a recordable TikTok video.')
          }

          const runOwnedSnapshot = createRunOwnedEvidenceSnapshotForCandidate({
            candidateId: entry.candidate.id,
            crawlSessionId,
            url: currentVideo.url,
            accessState: currentVideo.accessState,
            statusReason: currentVideo.statusReason,
            viewCount: currentVideo.viewCount,
            likeCount: currentVideo.likeCount,
            commentCount: currentVideo.commentCount,
            favoriteCount: currentVideo.favoriteCount,
            shareCount: currentVideo.shareCount,
          })
          const snapshotId = runOwnedSnapshot.snapshotId

          await processPerVideoEvidence({
            page: enrichmentPage,
            crawlSessionId,
            sourcePhase: input.phaseLabel ?? 'post_collection',
            videoId: entry.candidate.videoId,
            candidateId: entry.candidate.id,
            snapshotId,
            platformVideoId: currentVideo.platformVideoId,
            video: {
              platformVideoId: currentVideo.platformVideoId,
              url: currentVideo.url,
              authorHandle: currentVideo.authorHandle,
              caption: currentVideo.caption,
              durationSeconds: currentVideo.durationSeconds,
              publishTimestamp: currentVideo.publishTimestamp,
              accessState: currentVideo.accessState,
              statusReason: currentVideo.statusReason,
            },
            frameTimestamps,
            aiProviderMode: preset?.aiProviderMode ?? 'off',
            requireAi: false,
            keywordContext: keywordText,
            analysisProfile,
          })
          processedCount += 1
          candidateProcessed = true
        } finally {
          if (!enrichmentPage.isClosed()) {
            await enrichmentPage.close().catch(() => undefined)
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown enrichment failure.'

        if (isEnrichmentSessionLostError(error) || !getCurrentEnrichmentAvailability(controllerPage).ok) {
          const loss = resolveEnrichmentSessionLoss({
            page: controllerPage,
            failureDetail: message,
          })
          const recovered = await recoverEnrichmentControlPage({
            crawlSessionId,
            sessionProfile,
            keywordText,
            platformVideoId: entry.platformVideoId,
            processedCount,
            remainingQueuedCount: backlogCandidates.length - index - 1,
            failureCode: loss.code,
            failureDetail: loss.detail,
          })

          if (recovered.ok) {
            controllerPage = recovered.page
            continue
          }

          updateTaskCandidateWorkflowState({
            candidateId: entry.candidate.id,
            workflowState: 'retry_needed',
            stateReason: recovered.summary.candidateStateReason,
            latestCrawlSessionId: crawlSessionId,
            lastSnapshotId: entry.candidate.lastSnapshotId,
          })
          appendCrawlSessionEvent(crawlSessionId, 'enrichment_session_lost', recovered.summary.eventMessage)
          return {
            outcome: 'session_lost' as const,
            message: recovered.summary.runProgressNote,
            page: controllerPage,
          }
        }

        updateTaskCandidateWorkflowState({
          candidateId: entry.candidate.id,
          workflowState: 'retry_needed',
          stateReason: message,
          latestCrawlSessionId: crawlSessionId,
          lastSnapshotId: entry.candidate.lastSnapshotId,
        })
        appendCrawlSessionEvent(crawlSessionId, 'enrichment_failed', `Queued candidate ${entry.platformVideoId} needs retry: ${message}`)
        candidateProcessed = true
      }
    }
  }

  return {
    outcome: 'completed' as const,
    message: null,
    page: controllerPage,
  }
}

async function main() {
  const crawlSessionId = process.argv[2]

  if (!crawlSessionId) {
    throw new Error('Missing crawl session id for crawl-runner worker.')
  }

  const crawlSession = getCrawlSessionById(crawlSessionId)
  if (!crawlSession) {
    throw new Error(`Crawl session not found for ${crawlSessionId}.`)
  }

  if (!crawlSession.sessionProfileId) {
    updateCrawlSessionStatus(crawlSessionId, 'failed', {
      progressNote: 'Run cannot start without a selected session profile.',
      lastErrorText: 'Missing session profile.',
      finished: true,
    })
    appendCrawlSessionEvent(crawlSessionId, 'failed', 'Run failed because no session profile was attached.')
    return
  }

  if (!crawlSession.sourcingTaskId) {
    updateCrawlSessionStatus(crawlSessionId, 'failed', {
      progressNote: 'Run cannot start without a sourcing task.',
      lastErrorText: 'Missing sourcing task.',
      finished: true,
    })
    appendCrawlSessionEvent(crawlSessionId, 'failed', 'Run failed because no sourcing task was attached.')
    return
  }

  const sessionProfile = getSessionProfileById(crawlSession.sessionProfileId)
  if (!sessionProfile) {
    updateCrawlSessionStatus(crawlSessionId, 'failed', {
      progressNote: 'Run cannot start because the session profile could not be found.',
      lastErrorText: 'Session profile record missing.',
      finished: true,
    })
    appendCrawlSessionEvent(crawlSessionId, 'failed', 'Run failed because the saved session profile record no longer exists.')
    return
  }

  const preset = crawlSession.presetId ? getTaskPresetById(crawlSession.presetId) : null
  const analysisProfile = parseAnalysisProfileSnapshot(crawlSession.analysisProfileSnapshotJson)
  const initialUrl = buildTikTokSearchUrl(crawlSession.keywordText)

  updateCrawlSessionStatus(crawlSessionId, 'launching_browser', {
    progressNote: `Launching browser for keyword context "${crawlSession.keywordText}".`,
    lastErrorText: null,
  })
  appendCrawlSessionEvent(crawlSessionId, 'launching_browser', `Opening browser at ${initialUrl}`)

  try {
    const launchedBrowser = await launchSessionBrowser({
      sessionProfile,
      initialUrl,
    })
    let page = launchedBrowser.page
    const { launchMode, remoteDebuggingPort, attachSource, ownershipEvidence } = launchedBrowser
    appendCrawlSessionEvent(
      crawlSessionId,
      'browser_attached',
      `Browser control established via ${launchMode} on port ${remoteDebuggingPort} using ${attachSource}; ownership=${ownershipEvidence}.`,
    )
    appendCrawlSessionEvent(
      crawlSessionId,
      'awaiting_manual_capture',
      launchMode === 'attached'
        ? 'Attached to the existing manual browser session. The collector will queue candidates whenever the visible video changes.'
        : 'Opened a normal browser window for this saved session profile and attached to it. The collector will queue candidates whenever the visible video changes.',
    )

    if (launchMode === 'spawned') {
      updateSessionProfileLoginState({
        sessionId: sessionProfile.id,
        loginState: 'checking',
        loginStateDetail: 'unknown',
        message:
          'A project-managed browser window was opened for this saved session. Finish login or open a TikTok video there so later runs can reuse the same browser window.',
      })
    }

    let lastWaitingState: 'waiting' | 'login' | null = null
    let lastPlaybackEntryAttemptUrl: string | null = null
    let stopReason: 'approved_target' | 'collected_limit' | null = null
    let lastAdvanceFailureSignature: string | null = null
    let lastBlockingSignature: string | null = null
    let lastPlaybackStabilitySignature: string | null = null
    let stablePlaybackVideoId: string | null = null
    let stablePlaybackReadyPasses = 0
    let playbackRecoveryState = createPlaybackRecoveryState()
    let sessionMarkedReady = sessionProfile.loginState === 'ready'
    let blockingTerminalStatus: 'paused' | 'awaiting_manual_login' | null = null
    let blockingTerminalMessage: string | null = null

    const persistBlockingRunState = async (sessionState: ReturnType<typeof inferTikTokSessionState>, blockingLabel: string) => {
      const status = sessionState.state === 'rate_limited' || sessionState.state === 'restricted' ? 'paused' : 'awaiting_manual_login'
      updateCrawlSessionStatus(crawlSessionId, status, {
        progressNote: sessionState.message,
        lastErrorText: null,
      })

      const blockingSignature = `${blockingLabel}:${sessionState.state}:${page.url()}`
      if (lastBlockingSignature !== blockingSignature) {
        const diagnostic = await captureRunDiagnosticScreenshot(page, crawlSessionId, `${blockingLabel}-${sessionState.state}`)
        const diagnosticSuffix = diagnostic.imagePath
          ? ` Diagnostic screenshot: ${diagnostic.imagePath} (${diagnostic.status}).`
          : diagnostic.failureReason
            ? ` Diagnostic screenshot failed: ${diagnostic.failureReason}.`
            : ''
        appendCrawlSessionEvent(crawlSessionId, status, `${sessionState.message}${diagnosticSuffix}`)
        lastBlockingSignature = blockingSignature
      }

      if (crawlSession.sourcingTaskId) {
        updateSourcingTaskStatus(crawlSession.sourcingTaskId, 'active', {
          progressNote: `Waiting for a reusable TikTok session before collecting candidates. Last run blocked: ${sessionState.message}`,
        })
      }

      lastWaitingState = 'login'
      blockingTerminalStatus = status
      blockingTerminalMessage = sessionState.message
      return status
    }

    const initialTask = getSourcingTaskById(crawlSession.sourcingTaskId)
    const initialEvidenceBacklog = crawlSession.sourcingTaskId
      ? listEvidenceBacklogCandidatesForSourcingTask(crawlSession.sourcingTaskId, 500)
      : []
    const backlogEntryPlan = buildBacklogRecoveryExecutionPlan({
      queuedBacklogCount: initialEvidenceBacklog.length,
      availability: getCurrentEnrichmentAvailability(page),
    })

    if (crawlSession.sourcingTaskId && backlogEntryPlan.processBacklogFirst) {
      appendCrawlSessionEvent(
        crawlSessionId,
        'queued_backlog_detected',
        `Found ${initialEvidenceBacklog.length} retry-needed/queued backlog candidates from the same sourcing task before starting new collection. Resuming backlog first.`,
      )

      const backlogEnrichmentResult = await enrichQueuedCandidates({
        crawlSessionId,
        sourcingTaskId: crawlSession.sourcingTaskId,
        page,
        sessionProfile,
        keywordText: crawlSession.keywordText,
        preset,
        analysisProfile,
        phaseLabel: 'resume_backlog',
      })

      page = backlogEnrichmentResult.page
      const taskAfterBacklog = getSourcingTaskById(crawlSession.sourcingTaskId)

      if (backlogEnrichmentResult.outcome === 'session_lost') {
        updateCrawlSessionStatus(crawlSessionId, 'paused', {
          progressNote: backlogEnrichmentResult.message,
          lastErrorText: backlogEnrichmentResult.message,
          finished: true,
        })
        if (taskAfterBacklog) {
          updateSourcingTaskStatus(taskAfterBacklog.id, 'active', {
            progressNote: backlogEnrichmentResult.message,
          })
        }
        return
      }

      stopReason = getCollectionStopReason(taskAfterBacklog ?? initialTask)
      if (stopReason === 'approved_target') {
        appendCrawlSessionEvent(
          crawlSessionId,
          'collection_skipped_after_backlog',
          'Queued backlog processing alone satisfied the approval target, so no new collection was started.',
        )
      }
    }

    while (!page.isClosed()) {
      const latestCrawlSession = getCrawlSessionById(crawlSessionId)
      const sourcingTask = getSourcingTaskById(crawlSession.sourcingTaskId)
      if (!latestCrawlSession || !sourcingTask) {
        break
      }

      stopReason = getCollectionStopReason(sourcingTask)
      if (stopReason) {
        break
      }

      const ownership = inspectContextPageOwnership(page.context(), page)
      if (!ownership.ok || ownership.ownedPageIndex == null) {
        const ownershipMessage = buildOwnershipBlockedMessage(ownership)
        updateCrawlSessionStatus(crawlSessionId, 'paused', {
          progressNote: ownershipMessage,
          lastErrorText: ownershipMessage,
          finished: true,
        })
        updateSourcingTaskStatus(crawlSession.sourcingTaskId, 'active', {
          progressNote: ownershipMessage,
        })
        appendCrawlSessionEvent(crawlSessionId, 'ownership_blocked', ownershipMessage)
        return
      }

      const sessionSample = await collectTikTokSessionStateSample(page)
      const sessionState = resolvePersistedTikTokSessionState(
        sessionMarkedReady ? 'ready' : sessionProfile.loginState,
        inferTikTokSessionState(sessionSample),
      )

      if (sessionState.state === 'ready' && shouldMarkSessionAsReady(sessionState.detail) && !sessionMarkedReady) {
        updateSessionProfileLoginState({
          sessionId: sessionProfile.id,
          loginState: 'ready',
          loginStateDetail: sessionState.detail,
          message: sessionState.message,
        })
        sessionMarkedReady = true
      } else if (sessionState.state !== 'checking' && sessionState.state !== 'ready') {
        updateSessionProfileLoginState({
          sessionId: sessionProfile.id,
          loginState: sessionState.state,
          loginStateDetail: sessionState.detail,
          message: sessionState.message,
        })
        sessionMarkedReady = false
      }

      const currentVideo = await extractCurrentTikTokVideo(page)

      if (isBlockingRunState(sessionState.state)) {
        const status = await persistBlockingRunState(sessionState, currentVideo.platformVideoId ? 'playback-blocked' : 'session-blocked')
        if (status === 'paused' || status === 'awaiting_manual_login') {
          break
        }
      }

      if (sessionState.hasBlockingOverlay && !sessionState.canOperatePlayback && !sessionState.canOperateSearch) {
        await persistBlockingRunState(
          {
            ...sessionState,
            state: 'uncertain',
            detail: sessionState.detail ?? 'uncertain',
            message: sessionState.message || 'Another overlay is blocking TikTok interaction in this session.',
          },
          'overlay-blocked',
        )
        break
      }

      if (!currentVideo.platformVideoId || !currentVideo.url) {
        stablePlaybackVideoId = null
        stablePlaybackReadyPasses = 0
        playbackRecoveryState = createPlaybackRecoveryState()
        lastPlaybackStabilitySignature = null
        const currentPageUrl = page.url()

        if (sessionState.canOperateSearch && isLikelyTikTokSearchPage(currentPageUrl) && lastPlaybackEntryAttemptUrl !== currentPageUrl) {
          lastPlaybackEntryAttemptUrl = currentPageUrl
          appendCrawlSessionEvent(
            crawlSessionId,
            'attempting_playback_entry',
            'No video playback record is visible yet. Attempting to open the first search result in the player view.',
          )

          const playbackResult = await enterTikTokPlaybackFromSearch(page)
          if (playbackResult.entered) {
            appendCrawlSessionEvent(
              crawlSessionId,
              'entered_playback_page',
              `Entered the playback page from search results using ${playbackResult.method ?? 'unknown'}. Target url: ${playbackResult.targetUrl ?? 'unknown'}.`,
            )
            lastWaitingState = null
            await page.waitForTimeout(1200)
            continue
          }

          if (playbackResult.attempted) {
            appendCrawlSessionEvent(
              crawlSessionId,
              'playback_entry_failed',
              playbackResult.failureReason ?? 'A playback-entry attempt ran, but the page did not transition into a playable video view.',
            )
          }
        }

        if (lastWaitingState !== 'waiting') {
          updateCrawlSessionStatus(crawlSessionId, 'awaiting_manual_capture', {
            progressNote: sessionState.message,
            lastErrorText: null,
          })
          appendCrawlSessionEvent(
            crawlSessionId,
            'awaiting_manual_capture',
            currentVideo.statusReason ?? sessionState.message ?? 'No recordable video id was visible on the current page yet.',
          )
          lastWaitingState = 'waiting'
        }

        await page.waitForTimeout(2500)
        continue
      }

      const previousPlaybackSample =
        playbackRecoveryState.platformVideoId === currentVideo.platformVideoId
          ? {
              platformVideoId: playbackRecoveryState.platformVideoId,
              videoCurrentTime: playbackRecoveryState.lastCurrentTime,
            }
          : null
      const playbackStability = assessTikTokPlaybackStability({
        inferredState: sessionState,
        sample: sessionSample,
        platformVideoId: currentVideo.platformVideoId,
        previousPlaybackSample,
      })
      const recoveryObservation = updatePlaybackRecoveryState(playbackRecoveryState, {
        platformVideoId: currentVideo.platformVideoId,
        videoPaused: sessionSample.videoPaused,
        videoCurrentTime: sessionSample.videoCurrentTime,
      })
      playbackRecoveryState = recoveryObservation.state

      if (!playbackStability.ready) {
        stablePlaybackVideoId = null
        stablePlaybackReadyPasses = 0
        const stabilitySignature = `${currentVideo.platformVideoId}:${playbackStability.reason}:${page.url()}`
        const stabilityMessage = buildPlaybackStabilityMessage(playbackStability.reason, currentVideo.platformVideoId)

        if (lastPlaybackStabilitySignature !== stabilitySignature) {
          updateCrawlSessionStatus(crawlSessionId, 'running', {
            progressNote: stabilityMessage,
            lastErrorText: null,
          })
          appendCrawlSessionEvent(crawlSessionId, 'waiting_for_video_stability', stabilityMessage)
          lastPlaybackStabilitySignature = stabilitySignature
        }

        if (playbackStability.reason === 'video_paused' || playbackStability.reason === 'video_time_stalled') {
          const recoveryDecision = getPlaybackRecoveryDecision(playbackRecoveryState, playbackStability.reason)
          if (recoveryDecision.action === 'failed') {
            const failureMessage = buildVideoPlaybackUnrecoveredMessage(
              recoveryDecision.reason,
              currentVideo.platformVideoId,
            )
            updateCrawlSessionStatus(crawlSessionId, 'paused', {
              progressNote: failureMessage,
              lastErrorText: failureMessage,
              finished: true,
            })
            updateSourcingTaskStatus(crawlSession.sourcingTaskId, 'active', {
              progressNote: failureMessage,
            })
            appendCrawlSessionEvent(crawlSessionId, 'video_playback_unrecovered', failureMessage, {
              platformVideoId: currentVideo.platformVideoId,
              sourcePhase: 'live_loop',
              failureReason: recoveryDecision.reason,
            })
            return
          }

          if (recoveryDecision.action === 'attempt') {
            const beforeCurrentTime = sessionSample.videoCurrentTime
            playbackRecoveryState = markPlaybackRecoveryAttempt(playbackRecoveryState)
            appendCrawlSessionEvent(
              crawlSessionId,
              'video_playback_recovery_attempted',
              `Attempting playback recovery for ${currentVideo.platformVideoId} using ${recoveryDecision.method}. Attempt ${playbackRecoveryState.recoveryAttempts}.`,
              {
                platformVideoId: currentVideo.platformVideoId,
                sourcePhase: 'live_loop',
                failureReason: recoveryDecision.reason,
                recoveryMethod: recoveryDecision.method,
                recoveryAttempts: playbackRecoveryState.recoveryAttempts,
              },
            )

            const attemptResult = await attemptTikTokPlaybackRecovery(page, recoveryDecision.method)
            await page.waitForTimeout(850)
            const recoveredSample = await collectTikTokSessionStateSample(page)
            const recovered = didPlaybackRecover({
              beforeCurrentTime,
              afterCurrentTime: recoveredSample.videoCurrentTime,
              afterPaused: recoveredSample.videoPaused,
            })

            if (recovered) {
              appendCrawlSessionEvent(
                crawlSessionId,
                'video_playback_recovered',
                `Playback recovered for ${currentVideo.platformVideoId} after ${recoveryDecision.method} (${attemptResult.clicked ? 'clicked' : 'no visible target clicked'}).`,
                {
                  platformVideoId: currentVideo.platformVideoId,
                  sourcePhase: 'live_loop',
                  recoveryMethod: recoveryDecision.method,
                  recoveryAttempts: playbackRecoveryState.recoveryAttempts,
                },
              )
              playbackRecoveryState = createPlaybackRecoveryState()
              lastPlaybackStabilitySignature = null
              await page.waitForTimeout(450)
              continue
            }

            if (playbackRecoveryState.recoveryAttempts >= MAX_PLAYBACK_RECOVERY_ATTEMPTS) {
              const failureMessage = buildVideoPlaybackUnrecoveredMessage(
                recoveryDecision.reason,
                currentVideo.platformVideoId,
              )
              updateCrawlSessionStatus(crawlSessionId, 'paused', {
                progressNote: failureMessage,
                lastErrorText: failureMessage,
                finished: true,
              })
              updateSourcingTaskStatus(crawlSession.sourcingTaskId, 'active', {
                progressNote: failureMessage,
              })
              appendCrawlSessionEvent(crawlSessionId, 'video_playback_unrecovered', failureMessage, {
                platformVideoId: currentVideo.platformVideoId,
                sourcePhase: 'live_loop',
                failureReason: recoveryDecision.reason,
              })
              return
            }
          }
        }

        await page.waitForTimeout(700)
        continue
      }

      if (stablePlaybackVideoId !== currentVideo.platformVideoId) {
        stablePlaybackVideoId = currentVideo.platformVideoId
        stablePlaybackReadyPasses = 1
        const stabilitySignature = `${currentVideo.platformVideoId}:warmup`
        const stabilityMessage = `Playback reached ${currentVideo.platformVideoId}, but the run is holding one more cycle to confirm the video is stable before acting.`

        if (lastPlaybackStabilitySignature !== stabilitySignature) {
          updateCrawlSessionStatus(crawlSessionId, 'running', {
            progressNote: stabilityMessage,
            lastErrorText: null,
          })
          appendCrawlSessionEvent(crawlSessionId, 'waiting_for_video_stability', stabilityMessage)
          lastPlaybackStabilitySignature = stabilitySignature
        }

        await page.waitForTimeout(600)
        continue
      }

      if (stablePlaybackReadyPasses < 2) {
        stablePlaybackReadyPasses += 1
        await page.waitForTimeout(450)
        continue
      }

      lastPlaybackEntryAttemptUrl = null
      lastBlockingSignature = null
      lastPlaybackStabilitySignature = null

      lastWaitingState = null
      const existingCandidate = findTaskCandidateForSourcingTaskPlatformVideo({
        sourcingTaskId: crawlSession.sourcingTaskId,
        platformVideoId: currentVideo.platformVideoId,
      })
      const duplicateDecision = planDuplicateVideoEncounter(existingCandidate)

      if (
        duplicateDecision.action === 'skip_existing' &&
        existingCandidate?.candidateId &&
        existingCandidate.videoId
      ) {
        const duplicateEventData = buildPerVideoEventData(
          {
            platformVideoId: currentVideo.platformVideoId,
            candidateId: existingCandidate.candidateId,
            snapshotId: existingCandidate.lastSnapshotId ?? '',
            sourcePhase: 'live_loop',
          },
          {
            workflowState: existingCandidate.workflowState,
            ocrStatus: 'skipped',
            analysisStatus: 'skipped',
          },
        )
        appendCrawlSessionEvent(
          crawlSessionId,
          'duplicate_video_skipped',
          `Skipped duplicate video ${currentVideo.platformVideoId}; candidate ${existingCandidate.candidateId} is already ${existingCandidate.workflowState}.`,
          {
            ...duplicateEventData,
            duplicateHandling: 'completed_candidate_skipped',
            existingWorkflowState: existingCandidate.workflowState,
          },
        )

        lastAdvanceFailureSignature = null
        const advanceResult = await advanceToNextTikTokVideo(page, currentVideo.platformVideoId)
        if (advanceResult.advanced) {
          appendCrawlSessionEvent(
            crawlSessionId,
            'advanced_video',
            buildAdvanceSuccessMessage(currentVideo.platformVideoId, advanceResult.method, advanceResult.nextVideoId),
            duplicateEventData,
          )
          stablePlaybackVideoId = null
          stablePlaybackReadyPasses = 0
          playbackRecoveryState = createPlaybackRecoveryState()
          await page.waitForTimeout(getAdvanceRetryDelayMs(advanceResult))
          continue
        }

        const failureMessage = formatAdvanceFailureMessage(currentVideo.platformVideoId, advanceResult)
        const failureSignature = `${currentVideo.platformVideoId}:${advanceResult.failureCode ?? 'unknown'}:${advanceResult.attemptedMethods.join('|')}`
        if (lastAdvanceFailureSignature !== failureSignature) {
          appendCrawlSessionEvent(crawlSessionId, 'advance_failed', failureMessage, duplicateEventData)
          lastAdvanceFailureSignature = failureSignature
        }

        if (advanceResult.failureCode === 'page_closed') {
          break
        }

        await page.waitForTimeout(getAdvanceRetryDelayMs(advanceResult))
        continue
      }

      if (duplicateDecision.action === 'retry_existing' && existingCandidate?.candidateId) {
        appendCrawlSessionEvent(
          crawlSessionId,
          'duplicate_video_retrying',
          `Duplicate video ${currentVideo.platformVideoId} belongs to retry-needed candidate ${existingCandidate.candidateId}; creating recovery-owned evidence instead of treating it as a fresh duplicate.`,
          buildPerVideoEventData(
            {
              platformVideoId: currentVideo.platformVideoId,
              candidateId: existingCandidate.candidateId,
              snapshotId: existingCandidate.lastSnapshotId ?? '',
              sourcePhase: 'live_loop',
            },
            {
              workflowState: 'retry_needed',
            },
          ),
        )
      }

      const result = recordVideoEncounter({
        crawlSessionId,
        keyword: latestCrawlSession.keywordText,
        sourceType: latestCrawlSession.sourceContext,
        platformVideoId: currentVideo.platformVideoId,
        url: currentVideo.url,
        authorHandle: currentVideo.authorHandle,
        authorAccountId: currentVideo.authorAccountId,
        caption: currentVideo.caption,
        durationSeconds: currentVideo.durationSeconds,
        publishTimestamp: currentVideo.publishTimestamp,
        viewCount: currentVideo.viewCount,
        likeCount: currentVideo.likeCount,
        commentCount: currentVideo.commentCount,
        favoriteCount: currentVideo.favoriteCount,
        shareCount: currentVideo.shareCount,
        accessState: currentVideo.accessState,
        statusReason: currentVideo.statusReason,
      })
      lastAdvanceFailureSignature = null
      const baseEventData = buildPerVideoEventData(
        {
          platformVideoId: currentVideo.platformVideoId,
          candidateId: result.candidateId,
          snapshotId: result.snapshotId,
          sourcePhase: 'live_loop',
        },
        {
          workflowState: result.candidateWorkflowState,
          ocrStatus: 'pending',
          analysisStatus: 'pending',
        },
      )

      updateCrawlSessionStatus(crawlSessionId, 'running', {
        progressNote: `Seen ${result.crawlSession.seenTotalCount} videos, collected ${result.sourcingTask.collectedCount}/${result.sourcingTask.collectedCountLimit}, approved ${result.sourcingTask.approvedCount}/${result.sourcingTask.approvedCountTarget}.`,
        lastErrorText: null,
      })
      appendCrawlSessionEvent(
        crawlSessionId,
        'video_stability_passed',
        `Playback stability gate passed for ${currentVideo.platformVideoId}.`,
        baseEventData,
      )
      appendCrawlSessionEvent(
        crawlSessionId,
        'candidate_recorded',
        `${result.wasNewTaskCandidate ? 'Recorded new candidate' : 'Refreshed existing candidate'} ${currentVideo.platformVideoId}. Workflow: ${result.candidateWorkflowState}.`,
        baseEventData,
      )

      const evidenceResult = await processPerVideoEvidence({
        page,
        crawlSessionId,
        sourcePhase: 'live_loop',
        videoId: result.videoId,
        candidateId: result.candidateId,
        snapshotId: result.snapshotId,
        platformVideoId: currentVideo.platformVideoId,
        video: {
          platformVideoId: currentVideo.platformVideoId,
          url: currentVideo.url,
          authorHandle: currentVideo.authorHandle,
          caption: currentVideo.caption,
          durationSeconds: currentVideo.durationSeconds,
          publishTimestamp: currentVideo.publishTimestamp,
          accessState: currentVideo.accessState,
          statusReason: currentVideo.statusReason,
        },
        frameTimestamps: preset?.frameTimestamps?.length ? preset.frameTimestamps : [1, 3, 8],
        aiProviderMode: preset?.aiProviderMode ?? 'off',
        requireAi: true,
        keywordContext: latestCrawlSession.keywordText,
        analysisProfile,
      })

      const advanceEventData = buildPerVideoEventData(
        {
          platformVideoId: currentVideo.platformVideoId,
          candidateId: result.candidateId,
          snapshotId: evidenceResult.snapshotId,
          sourcePhase: 'live_loop',
        },
        {
          workflowState: evidenceResult.candidateWorkflowState,
          ocrStatus: evidenceResult.ocrStatus,
          analysisStatus: evidenceResult.analysisStatus,
          decision: evidenceResult.decision,
          decisionReason: evidenceResult.decisionReason,
          evidenceCompleteness: evidenceResult.evidenceCompleteness,
          providerFailureKind: evidenceResult.providerFailureKind,
          savedVideoFrameCount: evidenceResult.savedVideoFrameCount,
          savedCaptureCount: evidenceResult.savedCaptureCount,
        },
      )

      const gateDecision = applyLiveLoopEvidenceGate({
        crawlSessionId,
        sourcingTaskId: crawlSession.sourcingTaskId,
        platformVideoId: currentVideo.platformVideoId,
        evidenceResult,
        advanceEventData,
      })
      if (!gateDecision.shouldAdvance) {
        return
      }

      const advanceResult = await advanceToNextTikTokVideo(page, currentVideo.platformVideoId)
      if (advanceResult.advanced) {
        appendCrawlSessionEvent(
          crawlSessionId,
          'advanced_video',
          buildAdvanceSuccessMessage(currentVideo.platformVideoId, advanceResult.method, advanceResult.nextVideoId),
          advanceEventData,
        )
        stablePlaybackVideoId = null
        stablePlaybackReadyPasses = 0
        playbackRecoveryState = createPlaybackRecoveryState()
        await page.waitForTimeout(getAdvanceRetryDelayMs(advanceResult))
      } else {
        const failureMessage = formatAdvanceFailureMessage(currentVideo.platformVideoId, advanceResult)
        const failureSignature = `${currentVideo.platformVideoId}:${advanceResult.failureCode ?? 'unknown'}:${advanceResult.attemptedMethods.join('|')}`
        if (lastAdvanceFailureSignature !== failureSignature) {
          appendCrawlSessionEvent(crawlSessionId, 'advance_failed', failureMessage, advanceEventData)
          lastAdvanceFailureSignature = failureSignature
        }

        if (advanceResult.failureCode === 'page_closed') {
          break
        }

        await page.waitForTimeout(getAdvanceRetryDelayMs(advanceResult))
      }
    }

    const finalTask = getSourcingTaskById(crawlSession.sourcingTaskId)
    stopReason = stopReason ?? getCollectionStopReason(finalTask)

    if (blockingTerminalStatus) {
      updateCrawlSessionStatus(crawlSessionId, blockingTerminalStatus, {
        progressNote: blockingTerminalMessage ?? 'This run stopped because the saved TikTok session needs manual attention.',
        lastErrorText: null,
        finished: true,
      })
      appendCrawlSessionEvent(
        crawlSessionId,
        'stopped_for_session_attention',
        'The run stopped before collection could continue because the saved TikTok session needs manual attention.',
      )
      return
    }

    if (finalTask && stopReason === 'approved_target') {
      updateSourcingTaskStatus(finalTask.id, 'approval_target_reached', {
        progressNote: `Approval target reached with ${finalTask.approvedCount}/${finalTask.approvedCountTarget} approved candidates.`,
        finished: true,
      })
      appendCrawlSessionEvent(crawlSessionId, 'collection_stopped', 'Stopped collection because the approved target is already satisfied.')
    } else if (finalTask && stopReason === 'collected_limit') {
      updateSourcingTaskStatus(finalTask.id, 'collected_limit_reached', {
        progressNote: `Collected limit reached with ${finalTask.collectedCount}/${finalTask.collectedCountLimit} candidates.`,
      })
      appendCrawlSessionEvent(crawlSessionId, 'collection_stopped', 'Stopped collection because the collected candidate limit was reached.')
    }

    let enrichmentResult:
      | {
          outcome: 'completed'
          message: null
          page: Awaited<ReturnType<typeof launchSessionBrowser>>['page']
        }
      | {
          outcome: 'session_lost'
          message: string
          page: Awaited<ReturnType<typeof launchSessionBrowser>>['page']
        } = {
      outcome: 'completed',
      message: null,
      page,
    }

    if (crawlSession.sourcingTaskId && stopReason !== 'approved_target') {
      enrichmentResult = await enrichQueuedCandidates({
        crawlSessionId,
        sourcingTaskId: crawlSession.sourcingTaskId,
        page,
        sessionProfile,
        keywordText: crawlSession.keywordText,
        preset,
        analysisProfile,
      })
      page = enrichmentResult.page
    }

    const refreshedTask = getSourcingTaskById(crawlSession.sourcingTaskId)
    if (enrichmentResult.outcome === 'session_lost') {
      updateCrawlSessionStatus(crawlSessionId, 'paused', {
        progressNote: enrichmentResult.message,
        lastErrorText: enrichmentResult.message,
        finished: true,
      })
      if (refreshedTask) {
        updateSourcingTaskStatus(refreshedTask.id, 'active', {
          progressNote: enrichmentResult.message,
        })
      }
      return
    }

    const browserWasClosed = page.isClosed()
    const completedProgressNote = refreshedTask
      ? browserWasClosed
        ? `Collection stopped. Approved ${refreshedTask.approvedCount}/${refreshedTask.approvedCountTarget}; collected ${refreshedTask.collectedCount}/${refreshedTask.collectedCountLimit}. Browser session closed during or before enrichment.`
        : `Collection stopped. Approved ${refreshedTask.approvedCount}/${refreshedTask.approvedCountTarget}; collected ${refreshedTask.collectedCount}/${refreshedTask.collectedCountLimit}. Browser left open.`
      : browserWasClosed
        ? 'Collection stopped after the browser session was closed.'
        : 'Collection stopped. Browser left open.'

    updateCrawlSessionStatus(crawlSessionId, 'completed', {
      progressNote: completedProgressNote,
      lastErrorText: null,
      finished: true,
    })
    appendCrawlSessionEvent(
      crawlSessionId,
      'completed',
      browserWasClosed
        ? 'The collection loop finished after the browser session was closed during or before enrichment.'
        : 'The collection loop finished and the browser session was left open.',
    )
  } catch (error) {
    if (error instanceof BrowserPageOwnershipError) {
      const ownershipMessage = buildOwnershipBlockedMessage(error.ownership)
      updateCrawlSessionStatus(crawlSessionId, 'paused', {
        progressNote: ownershipMessage,
        lastErrorText: ownershipMessage,
        finished: true,
      })
      if (crawlSession.sourcingTaskId) {
        updateSourcingTaskStatus(crawlSession.sourcingTaskId, 'active', {
          progressNote: ownershipMessage,
        })
      }
      appendCrawlSessionEvent(crawlSessionId, 'ownership_blocked', ownershipMessage)
      return
    }

    if (error instanceof BrowserAttachTimeoutError) {
      const failureSummary = buildRemoteBrowserAttachFailureStateSummary(error.diagnostics)

      updateCrawlSessionStatus(crawlSessionId, failureSummary.crawlSession.status, {
        progressNote: failureSummary.crawlSession.progressNote,
        lastErrorText: failureSummary.crawlSession.lastErrorText,
        finished: true,
      })
      updateSessionProfileLoginState({
        sessionId: sessionProfile.id,
        loginState: failureSummary.session.loginState,
        loginStateDetail: failureSummary.session.loginStateDetail,
        message: failureSummary.session.message,
      })
      if (crawlSession.sourcingTaskId) {
        updateSourcingTaskStatus(crawlSession.sourcingTaskId, failureSummary.sourcingTask.status, {
          progressNote: failureSummary.sourcingTask.progressNote,
        })
      }
      appendCrawlSessionEvent(crawlSessionId, 'attach_failed', failureSummary.eventMessage)
      return
    }

    const message = error instanceof Error ? error.message : 'Unknown crawl worker failure.'
    updateCrawlSessionStatus(crawlSessionId, 'failed', {
      progressNote: 'The crawl worker stopped because of an unexpected error.',
      lastErrorText: message,
      finished: true,
    })
    if (crawlSession.sourcingTaskId) {
      updateSourcingTaskStatus(crawlSession.sourcingTaskId, 'failed', {
        progressNote: message,
        finished: true,
      })
    }
    appendCrawlSessionEvent(crawlSessionId, 'failed', `The crawl worker failed: ${message}`)
    throw error
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
