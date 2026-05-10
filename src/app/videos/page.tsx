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
          <div className="table-grid">
            <div className="table-row-header">
              {videoCopy.columns.map((column) => (
                <span key={column}>{column}</span>
              ))}
            </div>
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

              return (
                <article key={video.id} className="table-row video-row">
                  <div>
                    <strong>{video.authorHandle ? `@${video.authorHandle}` : video.platformVideoId}</strong>
                    <p className="subtle-copy">{video.caption ?? videoCopy.noCaption}</p>
                    <div className="inline-meta">
                      <span className="tag">
                        {common.duration}: {video.durationSeconds ?? '—'}s
                      </span>
                      <StatusPill value={video.lastAccessState} locale={locale} />
                    </div>
                  </div>
                  <div>
                    <p>
                      {videoCopy.published}:{' '}
                      {video.publishTimestamp
                        ? new Date(video.publishTimestamp).toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US')
                        : '—'}
                    </p>
                    <p>
                      {common.views}: {formatMetric(video.latestSnapshot?.viewCount ?? null)}
                    </p>
                    <p>
                      {common.comments}: {formatMetric(video.latestSnapshot?.commentCount ?? null)}
                    </p>
                    <div>
                      <p>{videoCopy.overlayText}:</p>
                      {video.latestFrameTexts.length === 0 ? (
                        <p className="subtle-copy">{videoCopy.noneOverlay}</p>
                      ) : (
                        video.latestFrameTexts.map((frameText) => (
                          <p key={frameText} className="subtle-copy">
                            {frameText}
                          </p>
                        ))
                      )}
                    </div>
                    <div style={{ marginTop: 12 }}>
                      <p>{videoCopy.frameGallery}:</p>
                      {visibleFrames.length === 0 ? (
                        <p className="subtle-copy">{videoCopy.noFrameImages}</p>
                      ) : (
                        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8 }}>
                          {visibleFrames.map((frame) => (
                            <figure key={`${video.id}-${frame.frameIndex}-${frame.requestedSecond}`} style={{ margin: 0 }}>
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
                                    thumbnailWidth: 92,
                                    thumbnailHeight: 164,
                                    lightboxWidth: 720,
                                    lightboxHeight: 1280,
                                    thumbnailStyle: {
                                      width: 92,
                                      height: 164,
                                      objectFit: 'cover',
                                      borderRadius: 12,
                                      border: '1px solid var(--border-color)',
                                      background: 'rgba(255,255,255,0.04)',
                                    },
                                  },
                                ]}
                              />
                              <figcaption className="subtle-copy" style={{ marginTop: 6, maxWidth: 92 }}>
                                <div>F{frame.frameIndex + 1} · {frame.requestedSecond}s</div>
                                <div>{videoCopy.frameCaptureStatusLabel}: {getStatusLabel(frame.captureStatus, locale)}</div>
                                <div>{videoCopy.frameCaptureMethodLabel}: {frame.captureMethod ?? '—'}</div>
                              </figcaption>
                            </figure>
                          ))}
                        </div>
                      )}
                      {missingFrames.length ? (
                        <div style={{ marginTop: 10 }}>
                          <p className="subtle-copy">{videoCopy.frameCaptureMissingLabel}:</p>
                          {missingFrames.map((frame) => (
                            <p key={`${video.id}-missing-${frame.frameIndex}-${frame.requestedSecond}`} className="subtle-copy">
                              F{frame.frameIndex + 1} · {frame.requestedSecond}s · {videoCopy.frameCaptureFailureLabel}: {frame.captureFailureReason ?? 'unknown'}
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div style={{ marginTop: 12 }}>
                      <p>{videoCopy.pageContextTitle}:</p>
                      {!pageContextCapture ? (
                        <p className="subtle-copy">{videoCopy.pageContextNone}</p>
                      ) : (
                        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap', marginTop: 8 }}>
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
                                  thumbnailStyle: {
                                    width: 180,
                                    height: 102,
                                    objectFit: 'cover',
                                    borderRadius: 12,
                                    border: '1px solid var(--border-color)',
                                    background: 'rgba(255,255,255,0.04)',
                                  },
                                },
                              ]}
                            />
                          ) : null}
                          <div style={{ maxWidth: 320 }}>
                            <p className="subtle-copy">{pageContextCapture.overlayText || videoCopy.pageContextNone}</p>
                            <p className="subtle-copy">{videoCopy.frameCaptureStatusLabel}: {getStatusLabel(pageContextCapture.captureStatus, locale)}</p>
                            <p className="subtle-copy">{videoCopy.frameCaptureMethodLabel}: {pageContextCapture.captureMethod ?? '—'}</p>
                            {pageContextCapture.captureFailureReason ? (
                              <p className="subtle-copy">{videoCopy.frameCaptureFailureLabel}: {pageContextCapture.captureFailureReason}</p>
                            ) : null}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <p>
                      {videoCopy.viewDelta}: {formatMetric(growth.viewDelta)}
                    </p>
                    <p>
                      {common.ratio}: {growth.viewRatio ?? '—'}
                    </p>
                    <p>
                      {videoCopy.likeDelta}: {formatMetric(growth.likeDelta)}
                    </p>
                    <p>
                      {videoCopy.commentDelta}: {formatMetric(growth.commentDelta)}
                    </p>
                    <div style={{ marginTop: 12 }}>
                      <p>{videoCopy.aiStatusLabel}: {latestAiAnalysis ? latestAiAnalysis.analysisStatus : videoCopy.aiMissing}</p>
                      <p>{videoCopy.aiProviderLabel}: {latestAiAnalysis?.providerLabel ?? latestAiAnalysis?.providerMode ?? '—'}</p>
                      <p>{videoCopy.aiGeneratedLabel}: {getAiGeneratedLabel(latestAiAnalysis?.isAiGenerated ?? null, videoCopy)}</p>
                      <p>{videoCopy.aiSceneSummary}: {latestAiAnalysis?.sceneSummary ?? '—'}</p>
                      <p>{videoCopy.aiEvidenceSources}: {latestAiAnalysis?.evidenceSources.join(', ') || '—'}</p>
                      <p>{videoCopy.evidenceAgreementLabel}: {getEvidenceAgreementLabel(evidenceAgreement.status, videoCopy)}</p>
                      {evidenceAgreement.supportedTerms.length ? (
                        <p className="subtle-copy">{videoCopy.evidenceSupportedTerms}: {evidenceAgreement.supportedTerms.join(', ')}</p>
                      ) : null}
                      {evidenceAgreement.missingTerms.length ? (
                        <p className="subtle-copy">{videoCopy.evidenceMissingTerms}: {evidenceAgreement.missingTerms.join(', ')}</p>
                      ) : null}
                      {latestAiAnalysis?.failureReason ? (
                        <p className="subtle-copy">{videoCopy.aiFailureReason}: {latestAiAnalysis.failureReason}</p>
                      ) : null}
                    </div>
                  </div>
                  <div>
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
                    <div style={{ marginTop: 12 }}>
                      <p>{videoCopy.aiMatchedTerms}:</p>
                      {latestAiAnalysis?.matchedTerms.length ? (
                        latestAiAnalysis.matchedTerms.map((tag) => (
                          <span key={tag} className="tag tag-evidence" style={{ marginRight: 8 }}>
                            {tag}
                          </span>
                        ))
                      ) : (
                        <p className="subtle-copy">{videoCopy.aiNoMatchedTerms}</p>
                      )}
                    </div>
                    <div style={{ marginTop: 12 }}>
                      <p>
                        {videoCopy.evaluationTitle}: {getEvaluationLabel(video.latestEvaluation?.evaluationStatus ?? null, videoCopy)}
                      </p>
                      <p className="subtle-copy">Workflow: {video.latestTaskCandidate?.workflowState ?? '—'}</p>
                      {video.latestEvaluation ? (
                        <p className="subtle-copy">
                          {videoCopy.evaluationUpdatedAt}:{' '}
                          {new Date(video.latestEvaluation.createdAt).toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US')}
                        </p>
                      ) : null}
                      <form action={saveAnalysisEvaluationAction} className="inline-meta" style={{ marginTop: 8, gap: 8 }}>
                        <input type="hidden" name="videoId" value={video.id} />
                        <input type="hidden" name="candidateId" value={video.latestTaskCandidate?.id ?? ''} />
                        <input type="hidden" name="returnTo" value={videoReturnTo} />
                        <PendingSubmitButton name="evaluationStatus" value="accepted" className="secondary-button" pendingLabel={actionPendingLabel}>
                          {videoCopy.markAccepted}
                        </PendingSubmitButton>
                        <PendingSubmitButton name="evaluationStatus" value="rejected" className="secondary-button" pendingLabel={actionPendingLabel}>
                          {videoCopy.markRejected}
                        </PendingSubmitButton>
                        <PendingSubmitButton name="evaluationStatus" value="uncertain" className="secondary-button" pendingLabel={actionPendingLabel}>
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

