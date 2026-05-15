import { saveAnalysisEvaluationAction } from '@/lib/actions'
import { FrameLightboxGallery } from '@/components/frame-lightbox-gallery'
import { PendingSubmitButton } from '@/components/pending-submit-button'
import { StatusPill } from '@/components/status-pill'
import { getEvidenceAgreementDetails, type EvidenceAgreement } from '@/lib/domain/evidence-agreement'
import { filterReviewRows } from '@/lib/domain/review-export'
import { computeGrowthMetrics, formatMetric } from '@/lib/domain/video-metrics'
import { getDictionary, getStatusLabel } from '@/lib/i18n'
import { getCurrentLocale } from '@/lib/i18n.server'
import { getReviewInsights } from '@/lib/repository'
import type { AnalysisEvaluationStatus } from '@/lib/types'

export const dynamic = 'force-dynamic'

type AiFilter = 'all' | 'only_ai' | 'hide_ai'
type EvaluationFilter = 'all' | 'unevaluated' | AnalysisEvaluationStatus

function buildFrameImageUrl(imagePath: string) {
  return `/api/frame-captures?path=${encodeURIComponent(imagePath)}`
}

function normalizeQueryValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] ?? ''
  }

  return value ?? ''
}

function summarizeText(value: string | null | undefined, maxLength = 150) {
  const normalized = value?.replace(/\s+/g, ' ').trim() ?? ''

  if (!normalized) {
    return ''
  }

  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}...` : normalized
}

function getVideosActionErrorNotice(code: string, locale: 'zh-CN' | 'en') {
  if (code !== 'evaluation_invalid_submission') {
    return null
  }

  return locale === 'zh-CN'
    ? {
        title: '评估没有保存。',
        message: '缺少视频 ID 或评估状态无效。请刷新页面后重新点击评估按钮。',
      }
    : {
        title: 'The evaluation was not saved.',
        message: 'The video ID or evaluation status was missing. Refresh the page and try again.',
      }
}

function normalizeAiFilter(value: string): AiFilter {
  if (value === 'only_ai' || value === 'hide_ai') {
    return value
  }

  return 'all'
}

function normalizeEvaluationFilter(value: string): EvaluationFilter {
  if (value === 'accepted' || value === 'rejected' || value === 'uncertain' || value === 'unevaluated') {
    return value
  }

  return 'all'
}

function getAiGeneratedLabel(
  value: boolean | null,
  copy: {
    aiGeneratedYes: string
    aiGeneratedNo: string
    aiGeneratedUnknown: string
  },
) {
  if (value === true) {
    return copy.aiGeneratedYes
  }

  if (value === false) {
    return copy.aiGeneratedNo
  }

  return copy.aiGeneratedUnknown
}

function getEvaluationLabel(
  value: AnalysisEvaluationStatus | null,
  copy: {
    evaluationAccepted: string
    evaluationRejected: string
    evaluationUncertain: string
    evaluationMissing: string
  },
) {
  if (value === 'accepted') {
    return copy.evaluationAccepted
  }

  if (value === 'rejected') {
    return copy.evaluationRejected
  }

  if (value === 'uncertain') {
    return copy.evaluationUncertain
  }

  return copy.evaluationMissing
}

function getEvidenceAgreementLabel(
  value: EvidenceAgreement,
  copy: {
    evidenceAgreementSupported: string
    evidenceAgreementNeedsReview: string
    evidenceAgreementOcrOnly: string
    evidenceAgreementUnavailable: string
  },
) {
  if (value === 'supported') {
    return copy.evidenceAgreementSupported
  }

  if (value === 'needs_review') {
    return copy.evidenceAgreementNeedsReview
  }

  if (value === 'ocr_only') {
    return copy.evidenceAgreementOcrOnly
  }

  return copy.evidenceAgreementUnavailable
}

export default async function VideosPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const locale = await getCurrentLocale()
  const copy = getDictionary(locale)
  const common = copy.common
  const videoCopy = copy.videos
  const actionPendingLabel = locale === 'zh-CN' ? '保存中...' : 'Saving...'
  const resolvedSearchParams = (await searchParams) ?? {}
  const aiFilter = normalizeAiFilter(normalizeQueryValue(resolvedSearchParams.aiFilter))
  const evaluationFilter = normalizeEvaluationFilter(normalizeQueryValue(resolvedSearchParams.evaluationFilter))
  const actionError = normalizeQueryValue(resolvedSearchParams.actionError)
  const actionErrorNotice = getVideosActionErrorNotice(actionError, locale)
  const allVideos = getReviewInsights(24)
  const videos = filterReviewRows(allVideos, aiFilter, evaluationFilter)
  const videoReturnTo = `/videos?${new URLSearchParams({
    aiFilter,
    evaluationFilter,
  }).toString()}`
  const exportHref = "/api/videos/export?" + new URLSearchParams({
    aiFilter,
    evaluationFilter,
  }).toString()

  return (
    <div className="page-stack">
      <section className="page-hero">
        <div>
          <p className="eyebrow">{videoCopy.eyebrow}</p>
          <h1>{videoCopy.title}</h1>
          <p className="subtle-copy">{videoCopy.description}</p>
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

      <section className="surface-card section-card">
        <div className="section-header">
          <div>
            <h2>{videoCopy.queueTitle}</h2>
            <p className="subtle-copy">{videoCopy.queueDescription}</p>
          </div>
        </div>
        <form method="GET" className="form-grid" style={{ marginBottom: 20 }}>
          <div className="form-grid compact-two">
            <div className="field">
              <label htmlFor="aiFilter">{videoCopy.aiFilterLabel}</label>
              <select id="aiFilter" name="aiFilter" defaultValue={aiFilter}>
                <option value="all">{videoCopy.aiFilterAll}</option>
                <option value="only_ai">{videoCopy.aiFilterOnlyAi}</option>
                <option value="hide_ai">{videoCopy.aiFilterHideAi}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="evaluationFilter">{videoCopy.evaluationFilterLabel}</label>
              <select id="evaluationFilter" name="evaluationFilter" defaultValue={evaluationFilter}>
                <option value="all">{videoCopy.evaluationFilterAll}</option>
                <option value="unevaluated">{videoCopy.evaluationFilterUnevaluated}</option>
                <option value="accepted">{videoCopy.evaluationAccepted}</option>
                <option value="rejected">{videoCopy.evaluationRejected}</option>
                <option value="uncertain">{videoCopy.evaluationUncertain}</option>
              </select>
            </div>
          </div>
          <div className="action-row">
            <button type="submit" className="secondary-button">
              {videoCopy.applyFilters}
            </button>
            <a href={exportHref} className="secondary-button">
              {videoCopy.exportCsv}
            </a>
            <span className="subtle-copy">
              {videoCopy.resultsCount}: {videos.length}/{allVideos.length}
            </span>
          </div>
        </form>
        {videos.length === 0 ? (
          <div className="empty-state">
            <p>{videoCopy.empty}</p>
            <p className="subtle-copy">{videoCopy.emptyHint}</p>
          </div>
        ) : (
          <div className="review-video-grid">
            {videos.map((video) => {
              const growth = computeGrowthMetrics(video.previousSnapshot, video.latestSnapshot)
              const latestAiAnalysis = video.latestAiAnalysis
              const visibleFrames = video.latestFrameCaptures.filter((frame) => frame.imagePath)
              const missingFrames = video.latestFrameCaptures.filter((frame) => !frame.imagePath)
              const pageContextCapture = video.latestPageContextCapture
              const evidenceTexts = pageContextCapture?.overlayText && pageContextCapture.overlayText !== 'none'
                ? [...video.latestFrameTexts, `Page context: ${pageContextCapture.overlayText}`]
                : video.latestFrameTexts
              const evidenceAgreement = getEvidenceAgreementDetails(
                evidenceTexts,
                latestAiAnalysis?.matchedTerms ?? [],
                latestAiAnalysis?.evidenceSources ?? [],
              )
              const captionSummary = summarizeText(video.caption ?? videoCopy.noCaption, 140)
              const frameTextSummary = summarizeText(video.latestFrameTexts[0] ?? '', 140)
              const frameTextFull = video.latestFrameTexts.join('\n')
              const pageContextSummary = summarizeText(
                pageContextCapture?.overlayText && pageContextCapture.overlayText !== 'none'
                  ? pageContextCapture.overlayText
                  : '',
                140,
              )
              const aiSceneSummary = summarizeText(latestAiAnalysis?.sceneSummary ?? '', 140)
              const aiFailureSummary = summarizeText(latestAiAnalysis?.failureReason ?? '', 120)
              const selectedEvaluation = video.latestEvaluation?.evaluationStatus ?? null

              return (
                <article key={video.id} className="review-video-card">
                  <div className="review-video-evidence-panel">
                    <div className="section-header">
                      <div>
                        <strong>{videoCopy.frameGallery}</strong>
                        <p className="subtle-copy">
                          {video.authorHandle ? `@${video.authorHandle}` : video.platformVideoId}
                        </p>
                      </div>
                      <StatusPill value={video.lastAccessState} locale={locale} />
                    </div>
                    {visibleFrames.length === 0 ? (
                      <div className="compact-empty-state">
                        <p>{videoCopy.noFrameImages}</p>
                      </div>
                    ) : (
                      <div className="review-evidence-gallery">
                        {visibleFrames.map((frame) => (
                          <figure key={`${video.id}-${frame.frameIndex}-${frame.requestedSecond}`} className="review-frame-figure">
                            <FrameLightboxGallery
                              title={locale === 'zh-CN' ? '截图预览' : 'Screenshot preview'}
                              emptyLabel={videoCopy.noFrameImages}
                              closeLabel={locale === 'zh-CN' ? '关闭' : 'Close'}
                              frames={[
                                {
                                  id: `${video.id}-${frame.frameIndex}-${frame.requestedSecond}`,
                                  imageUrl: buildFrameImageUrl(frame.imagePath!),
                                  alt: `${video.platformVideoId} frame ${frame.frameIndex + 1}`,
                                  label: `${video.platformVideoId} frame ${frame.frameIndex + 1}`,
                                  meta: [`F${frame.frameIndex + 1}`, `${frame.requestedSecond}s`, getStatusLabel(frame.captureStatus, locale)],
                                  thumbnailWidth: 132,
                                  thumbnailHeight: 235,
                                  lightboxWidth: 720,
                                  lightboxHeight: 1280,
                                  thumbnailClassName: 'review-video-frame-thumb',
                                },
                              ]}
                            />
                            <figcaption className="subtle-copy">
                              F{frame.frameIndex + 1} · {frame.requestedSecond}s · {getStatusLabel(frame.captureStatus, locale)}
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    )}
                    {pageContextCapture ? (
                      <div className="review-page-context">
                        <strong>{videoCopy.pageContextTitle}</strong>
                        <div className="review-page-context-row">
                          {pageContextCapture.imagePath ? (
                            <FrameLightboxGallery
                              title={locale === 'zh-CN' ? '页面上下文截图' : 'Page context screenshot'}
                              emptyLabel={videoCopy.pageContextNone}
                              closeLabel={locale === 'zh-CN' ? '关闭' : 'Close'}
                              frames={[
                                {
                                  id: `${video.id}-page-context`,
                                  imageUrl: buildFrameImageUrl(pageContextCapture.imagePath),
                                  alt: `${video.platformVideoId} page context`,
                                  label: `${video.platformVideoId} page context`,
                                  meta: [getStatusLabel(pageContextCapture.captureStatus, locale)],
                                  thumbnailWidth: 180,
                                  thumbnailHeight: 102,
                                  lightboxWidth: 960,
                                  lightboxHeight: 540,
                                  thumbnailClassName: 'review-video-context-thumb',
                                },
                              ]}
                            />
                          ) : null}
                          <div>
                            <p className="subtle-copy">{pageContextSummary || videoCopy.pageContextNone}</p>
                            <p className="subtle-copy">{videoCopy.frameCaptureStatusLabel}: {getStatusLabel(pageContextCapture.captureStatus, locale)}</p>
                            {pageContextCapture.captureFailureReason ? (
                              <details>
                                <summary>{videoCopy.frameCaptureFailureLabel}</summary>
                                <p className="subtle-copy">{pageContextCapture.captureFailureReason}</p>
                              </details>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ) : null}
                    {missingFrames.length ? (
                      <details className="review-summary-details">
                        <summary>{videoCopy.frameCaptureMissingLabel}: {missingFrames.length}</summary>
                        {missingFrames.map((frame) => (
                          <p key={`${video.id}-missing-${frame.frameIndex}-${frame.requestedSecond}`} className="subtle-copy">
                            F{frame.frameIndex + 1} · {frame.requestedSecond}s · {videoCopy.frameCaptureFailureLabel}: {frame.captureFailureReason ?? 'unknown'}
                          </p>
                        ))}
                      </details>
                    ) : null}
                  </div>

                  <div className="review-video-summary-panel">
                    <strong>{video.authorHandle ? `@${video.authorHandle}` : video.platformVideoId}</strong>
                    <p className="subtle-copy">{captionSummary}</p>
                    {video.caption && captionSummary !== video.caption ? (
                      <details className="review-summary-details">
                        <summary>{locale === 'zh-CN' ? '展开完整文案' : 'Open full caption'}</summary>
                        <p className="subtle-copy">{video.caption}</p>
                      </details>
                    ) : null}
                    <div className="inline-meta">
                      <span className="tag">{common.duration}: {video.durationSeconds ?? '—'}s</span>
                      <span className="tag">{common.views}: {formatMetric(video.latestSnapshot?.viewCount ?? null)}</span>
                      <span className="tag">{common.comments}: {formatMetric(video.latestSnapshot?.commentCount ?? null)}</span>
                    </div>
                    <div className="review-summary-grid">
                      <span>{videoCopy.published}: {video.publishTimestamp ? new Date(video.publishTimestamp).toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US') : '—'}</span>
                      <span>{videoCopy.viewDelta}: {formatMetric(growth.viewDelta)}</span>
                      <span>{common.ratio}: {growth.viewRatio ?? '—'}</span>
                      <span>{videoCopy.likeDelta}: {formatMetric(growth.likeDelta)}</span>
                      <span>{videoCopy.commentDelta}: {formatMetric(growth.commentDelta)}</span>
                    </div>
                    <div>
                      <strong>{videoCopy.overlayText}</strong>
                      {frameTextSummary ? (
                        <p className="subtle-copy">{frameTextSummary}</p>
                      ) : (
                        <p className="subtle-copy">{videoCopy.noneOverlay}</p>
                      )}
                      {frameTextFull && frameTextSummary !== frameTextFull ? (
                        <details className="review-summary-details">
                          <summary>{locale === 'zh-CN' ? '展开完整 OCR 文本' : 'Open full OCR text'}</summary>
                          <p className="subtle-copy">{frameTextFull}</p>
                        </details>
                      ) : null}
                    </div>
                  </div>

                  <div className="review-video-ai-panel">
                    <strong>{videoCopy.aiStatusLabel}: {latestAiAnalysis ? latestAiAnalysis.analysisStatus : videoCopy.aiMissing}</strong>
                    <div className="review-summary-grid">
                      <span>{videoCopy.aiProviderLabel}: {latestAiAnalysis?.providerLabel ?? latestAiAnalysis?.providerMode ?? '—'}</span>
                      <span>{videoCopy.aiGeneratedLabel}: {getAiGeneratedLabel(latestAiAnalysis?.isAiGenerated ?? null, videoCopy)}</span>
                      <span>{videoCopy.evidenceAgreementLabel}: {getEvidenceAgreementLabel(evidenceAgreement.status, videoCopy)}</span>
                    </div>
                    <p className="subtle-copy">{aiSceneSummary || '—'}</p>
                    {latestAiAnalysis?.sceneSummary && aiSceneSummary !== latestAiAnalysis.sceneSummary ? (
                      <details className="review-summary-details">
                        <summary>{videoCopy.aiSceneSummary}</summary>
                        <p className="subtle-copy">{latestAiAnalysis.sceneSummary}</p>
                      </details>
                    ) : null}
                    {latestAiAnalysis?.evidenceSources.length ? (
                      <details className="review-summary-details">
                        <summary>{videoCopy.aiEvidenceSources}</summary>
                        <p className="subtle-copy">{latestAiAnalysis.evidenceSources.join(', ')}</p>
                      </details>
                    ) : null}
                    {evidenceAgreement.supportedTerms.length ? (
                      <p className="subtle-copy">{videoCopy.evidenceSupportedTerms}: {evidenceAgreement.supportedTerms.join(', ')}</p>
                    ) : null}
                    {evidenceAgreement.missingTerms.length ? (
                      <details className="review-summary-details">
                        <summary>{videoCopy.evidenceMissingTerms}</summary>
                        <p className="subtle-copy">{evidenceAgreement.missingTerms.join(', ')}</p>
                      </details>
                    ) : null}
                    {latestAiAnalysis?.failureReason ? (
                      <details className="review-summary-details">
                        <summary>{videoCopy.aiFailureReason}: {aiFailureSummary}</summary>
                        <p className="subtle-copy">{latestAiAnalysis.failureReason}</p>
                      </details>
                    ) : null}
                  </div>

                  <div className="review-video-review-panel">
                    <div className="inline-meta">
                      {video.evidenceTags.map((tag) => (
                        <span key={tag} className="tag tag-evidence">
                          {tag}
                        </span>
                      ))}
                      {video.manualTags.map((tag) => (
                        <span key={tag} className="tag tag-manual">
                          {tag}
                        </span>
                      ))}
                      {video.systemTags.map((tag) => (
                        <span key={tag} className="tag tag-system">
                          {tag}
                        </span>
                      ))}
                    </div>
                    <div>
                      <p>{videoCopy.aiMatchedTerms}:</p>
                      {latestAiAnalysis?.matchedTerms.length ? (
                        <div className="inline-meta">
                          {latestAiAnalysis.matchedTerms.map((tag) => (
                            <span key={tag} className="tag tag-evidence">
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="subtle-copy">{videoCopy.aiNoMatchedTerms}</p>
                      )}
                    </div>
                    <div>
                      <p>
                        {videoCopy.evaluationTitle}: {getEvaluationLabel(selectedEvaluation, videoCopy)}
                      </p>
                      <p className="subtle-copy">Workflow: {video.latestTaskCandidate?.workflowState ?? '—'}</p>
                      {video.latestEvaluation ? (
                        <p className="subtle-copy">
                          {videoCopy.evaluationUpdatedAt}:{' '}
                          {new Date(video.latestEvaluation.createdAt).toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US')}
                        </p>
                      ) : null}
                      <form action={saveAnalysisEvaluationAction} className="inline-meta review-action-group">
                        <input type="hidden" name="videoId" value={video.id} />
                        <input type="hidden" name="candidateId" value={video.latestTaskCandidate?.id ?? ''} />
                        <input type="hidden" name="returnTo" value={videoReturnTo} />
                        <PendingSubmitButton
                          name="evaluationStatus"
                          value="accepted"
                          className={`secondary-button ${selectedEvaluation === 'accepted' ? 'button-selected' : ''}`}
                          pendingLabel={actionPendingLabel}
                        >
                          {videoCopy.markAccepted}
                        </PendingSubmitButton>
                        <PendingSubmitButton
                          name="evaluationStatus"
                          value="rejected"
                          className={`secondary-button ${selectedEvaluation === 'rejected' ? 'button-selected' : ''}`}
                          pendingLabel={actionPendingLabel}
                        >
                          {videoCopy.markRejected}
                        </PendingSubmitButton>
                        <PendingSubmitButton
                          name="evaluationStatus"
                          value="uncertain"
                          className={`secondary-button ${selectedEvaluation === 'uncertain' ? 'button-selected' : ''}`}
                          pendingLabel={actionPendingLabel}
                        >
                          {videoCopy.markUncertain}
                        </PendingSubmitButton>
                      </form>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
