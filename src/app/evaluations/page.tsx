import { saveAnalysisEvaluationAction } from '@/lib/actions'
import { FrameLightboxGallery } from '@/components/frame-lightbox-gallery'
import { PendingSubmitButton } from '@/components/pending-submit-button'
import {
  getLatestEvaluationStatus,
  matchesEvaluationProviderFilter,
  matchesEvaluationStatusFilter,
  matchesEvaluationTaskFilter,
  normalizeEvaluationProviderFilter,
  normalizeEvaluationStatusFilter,
  normalizeEvaluationTaskFilter,
  summarizeEvaluationRows,
} from '@/lib/domain/evaluation-metrics'
import { formatMetric } from '@/lib/domain/video-metrics'
import { getDictionary } from '@/lib/i18n'
import { getCurrentLocale } from '@/lib/i18n.server'
import { getReviewInsights, listSourcingTasks } from '@/lib/repository'

export const dynamic = 'force-dynamic'

function buildFrameImageUrl(imagePath: string) {
  return `/api/frame-captures?path=${encodeURIComponent(imagePath)}`
}

function normalizeQueryValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] ?? ''
  }

  return value ?? ''
}

function getEvaluationsActionErrorNotice(code: string, locale: 'zh-CN' | 'en') {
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

export default async function EvaluationsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const locale = await getCurrentLocale()
  const copy = getDictionary(locale)
  const common = copy.common
  const evaluationCopy = copy.evaluations
  const actionPendingLabel = locale === 'zh-CN' ? '保存中...' : 'Saving...'
  const resolvedSearchParams = (await searchParams) ?? {}
  const statusFilter = normalizeEvaluationStatusFilter(normalizeQueryValue(resolvedSearchParams.status))
  const providerFilter = normalizeEvaluationProviderFilter(normalizeQueryValue(resolvedSearchParams.provider))
  const actionError = normalizeQueryValue(resolvedSearchParams.actionError)
  const actionErrorNotice = getEvaluationsActionErrorNotice(actionError, locale)
  const allVideos = getReviewInsights(60).filter((video) => video.latestAiAnalysis || video.latestEvaluation)
  const taskIdsWithRows = Array.from(
    new Set(
      allVideos
        .map((video) => video.latestTaskCandidate?.sourcingTaskId ?? null)
        .filter((taskId): taskId is string => Boolean(taskId)),
    ),
  )
  const availableTaskIds = new Set(taskIdsWithRows)
  const taskFilter = normalizeEvaluationTaskFilter(normalizeQueryValue(resolvedSearchParams.task), availableTaskIds)
  const taskNameById = new Map(listSourcingTasks(100).map((task) => [task.id, task.name]))
  const evaluationReturnTo = `/evaluations?${new URLSearchParams({
    status: statusFilter,
    provider: providerFilter,
    task: taskFilter,
  }).toString()}`
  const summary = summarizeEvaluationRows(allVideos)
  const videos = allVideos.filter(
    (video) =>
      matchesEvaluationStatusFilter(video, statusFilter) &&
      matchesEvaluationProviderFilter(video, providerFilter) &&
      matchesEvaluationTaskFilter(video, taskFilter),
  )
  const taskFilterLabel = locale === 'zh-CN' ? '任务归属' : 'Task'
  const allTasksLabel = locale === 'zh-CN' ? '全部任务' : 'All tasks'
  const unassignedTaskLabel = locale === 'zh-CN' ? '无任务归属' : 'Unassigned'
  const taskOwnershipLabel = locale === 'zh-CN' ? '任务归属' : 'Task ownership'

  return (
    <div className="page-stack">
      <section className="page-hero">
        <div>
          <p className="eyebrow">{evaluationCopy.eyebrow}</p>
          <h1>{evaluationCopy.title}</h1>
          <p className="subtle-copy">{evaluationCopy.description}</p>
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

      <section className="metric-grid">
        <article className="metric-card">
          <span className="eyebrow">{evaluationCopy.metrics.total}</span>
          <strong>{summary.total}</strong>
          <p className="subtle-copy">{evaluationCopy.metrics.totalHint}</p>
        </article>
        <article className="metric-card">
          <span className="eyebrow">{evaluationCopy.metrics.evaluated}</span>
          <strong>{summary.evaluated}</strong>
          <p className="subtle-copy">{evaluationCopy.metrics.evaluatedHint}</p>
        </article>
        <article className="metric-card">
          <span className="eyebrow">{evaluationCopy.metrics.pending}</span>
          <strong>{summary.unevaluated}</strong>
          <p className="subtle-copy">{evaluationCopy.metrics.pendingHint}</p>
        </article>
        <article className="metric-card">
          <span className="eyebrow">{evaluationCopy.metrics.aiLikely}</span>
          <strong>{summary.likelyAiGenerated}</strong>
          <p className="subtle-copy">{evaluationCopy.metrics.aiLikelyHint}</p>
        </article>
      </section>

      <section className="surface-card section-card">
        <div className="section-header">
          <div>
            <h2>{evaluationCopy.filterTitle}</h2>
            <p className="subtle-copy">{evaluationCopy.filterDescription}</p>
          </div>
        </div>
        <form method="GET" className="form-grid">
          <div className="form-grid compact-three">
            <div className="field">
              <label htmlFor="status">{evaluationCopy.statusFilterLabel}</label>
              <select id="status" name="status" defaultValue={statusFilter}>
                <option value="all">{evaluationCopy.statusFilterAll}</option>
                <option value="unevaluated">{evaluationCopy.statusFilterUnevaluated}</option>
                <option value="accepted">{evaluationCopy.statusAccepted}</option>
                <option value="rejected">{evaluationCopy.statusRejected}</option>
                <option value="uncertain">{evaluationCopy.statusUncertain}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="provider">{evaluationCopy.providerFilterLabel}</label>
              <select id="provider" name="provider" defaultValue={providerFilter}>
                <option value="all">{evaluationCopy.providerFilterAll}</option>
                <option value="local">{evaluationCopy.providerLocal}</option>
                <option value="cloud">{evaluationCopy.providerCloud}</option>
                <option value="none">{evaluationCopy.providerNone}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="task">{taskFilterLabel}</label>
              <select id="task" name="task" defaultValue={taskFilter}>
                <option value="all">{allTasksLabel}</option>
                <option value="unassigned">{unassignedTaskLabel}</option>
                {taskIdsWithRows.map((taskId) => (
                  <option key={taskId} value={taskId}>
                    {taskNameById.get(taskId) ?? taskId}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="action-row">
            <button type="submit" className="secondary-button">
              {evaluationCopy.applyFilters}
            </button>
            <span className="subtle-copy">
              {evaluationCopy.visibleResults}: {videos.length}/{allVideos.length}
            </span>
          </div>
        </form>
      </section>

      <section className="surface-card section-card">
        <div className="section-header">
          <div>
            <h2>{evaluationCopy.queueTitle}</h2>
            <p className="subtle-copy">{evaluationCopy.queueDescription}</p>
          </div>
        </div>
        {videos.length === 0 ? (
          <div className="empty-state">
            <p>{evaluationCopy.empty}</p>
            <p className="subtle-copy">{evaluationCopy.emptyHint}</p>
          </div>
        ) : (
          <div className="table-grid">
            <div className="table-row-header">
              {evaluationCopy.columns.map((column) => (
                <span key={column}>{column}</span>
              ))}
            </div>
            {videos.map((video) => {
              const previewFrame = video.latestFrameCaptures.find((frame) => frame.imagePath) ?? null
              const latestEvaluation = video.latestEvaluation
              const latestAiAnalysis = video.latestAiAnalysis
              const taskId = video.latestTaskCandidate?.sourcingTaskId ?? null
              const taskLabel = taskId ? taskNameById.get(taskId) ?? taskId : unassignedTaskLabel

              return (
                <article key={video.id} className="table-row video-row">
                  <div>
                    <strong>{video.authorHandle ? `@${video.authorHandle}` : video.platformVideoId}</strong>
                    <p className="subtle-copy">{video.caption ?? evaluationCopy.noCaption}</p>
                    {previewFrame?.imagePath ? (
                      <FrameLightboxGallery
                        title={locale === 'zh-CN' ? '截图预览' : 'Screenshot preview'}
                        emptyLabel={evaluationCopy.empty}
                        closeLabel={locale === 'zh-CN' ? '关闭' : 'Close'}
                        frames={[
                          {
                            id: `${video.id}-preview`,
                            imageUrl: buildFrameImageUrl(previewFrame.imagePath),
                            alt: `${video.platformVideoId} preview frame`,
                            label: `${video.platformVideoId} preview frame`,
                            meta: [`F${previewFrame.frameIndex + 1}`, `${previewFrame.requestedSecond}s`],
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
                              marginTop: 10,
                            },
                          },
                        ]}
                      />
                    ) : null}
                  </div>
                  <div>
                    <p>{evaluationCopy.keywordContext}: {latestEvaluation?.keywordContext ?? common.none}</p>
                    <p>{taskOwnershipLabel}: {taskLabel}</p>
                    <p>{evaluationCopy.providerLabel}: {latestAiAnalysis?.providerLabel ?? latestAiAnalysis?.providerMode ?? evaluationCopy.providerNone}</p>
                    <p>{evaluationCopy.aiGeneratedLabel}: {latestAiAnalysis?.isAiGenerated === true ? evaluationCopy.aiGeneratedYes : latestAiAnalysis?.isAiGenerated === false ? evaluationCopy.aiGeneratedNo : evaluationCopy.aiGeneratedUnknown}</p>
                    <p>{evaluationCopy.overlayTextLabel}: {video.latestFrameTexts[0] ?? common.noneRecorded}</p>
                    <p>{evaluationCopy.matchedTermsLabel}: {latestAiAnalysis?.matchedTerms.join(', ') || common.none}</p>
                  </div>
                  <div>
                    <p>{common.views}: {formatMetric(video.latestSnapshot?.viewCount ?? null)}</p>
                    <p>{common.likes}: {formatMetric(video.latestSnapshot?.likeCount ?? null)}</p>
                    <p>{common.comments}: {formatMetric(video.latestSnapshot?.commentCount ?? null)}</p>
                    <p>{evaluationCopy.latestDecision}: {getLatestEvaluationStatus(video) ?? evaluationCopy.statusFilterUnevaluated}</p>
                  </div>
                  <div>
                    <form action={saveAnalysisEvaluationAction} className="form-grid">
                      <input type="hidden" name="videoId" value={video.id} />
                      <input type="hidden" name="returnTo" value={evaluationReturnTo} />
                      <div className="field">
                        <label htmlFor={`reviewer-note-${video.id}`}>{evaluationCopy.noteLabel}</label>
                        <input id={`reviewer-note-${video.id}`} name="reviewerNote" placeholder={evaluationCopy.notePlaceholder} defaultValue={latestEvaluation?.reviewerNote ?? ''} />
                      </div>
                      <div className="action-row" style={{ gap: 8 }}>
                        <PendingSubmitButton
                          name="evaluationStatus"
                          value="accepted"
                          className={`secondary-button ${latestEvaluation?.evaluationStatus === 'accepted' ? 'button-selected' : ''}`}
                          pendingLabel={actionPendingLabel}
                        >
                          {evaluationCopy.markAccepted}
                        </PendingSubmitButton>
                        <PendingSubmitButton
                          name="evaluationStatus"
                          value="rejected"
                          className={`secondary-button ${latestEvaluation?.evaluationStatus === 'rejected' ? 'button-selected' : ''}`}
                          pendingLabel={actionPendingLabel}
                        >
                          {evaluationCopy.markRejected}
                        </PendingSubmitButton>
                        <PendingSubmitButton
                          name="evaluationStatus"
                          value="uncertain"
                          className={`secondary-button ${latestEvaluation?.evaluationStatus === 'uncertain' ? 'button-selected' : ''}`}
                          pendingLabel={actionPendingLabel}
                        >
                          {evaluationCopy.markUncertain}
                        </PendingSubmitButton>
                      </div>
                    </form>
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
