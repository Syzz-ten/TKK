import { AiProbePanel } from '@/components/ai-probe-panel'
import { PendingSubmitButton } from '@/components/pending-submit-button'
import { SectionCard } from '@/components/section-card'
import { StatusPill } from '@/components/status-pill'
import { updateRuntimeSettingsAction } from '@/lib/actions'
import { formatMetric } from '@/lib/domain/video-metrics'
import { getDictionary } from '@/lib/i18n'
import { getCurrentLocale } from '@/lib/i18n.server'
import { getDashboardData, getReviewInsights } from '@/lib/repository'
import { getRuntimeReadiness } from '@/lib/runtime-readiness'
import { getRuntimeSettingsPageSnapshot } from '@/lib/runtime-settings'

export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  const locale = await getCurrentLocale()
  const copy = getDictionary(locale)
  const common = copy.common
  const dashboardCopy = copy.dashboard
  const dashboard = getDashboardData()
  const reviewQueue = getReviewInsights(4)
  const runtime = getRuntimeReadiness()
  const runtimeSettings = getRuntimeSettingsPageSnapshot()
  const configuredStatusLabel = locale === 'zh-CN' ? '已配置' : 'Configured'
  const missingStatusLabel = locale === 'zh-CN' ? '未配置' : 'Not configured'
  const keepExistingKeyHint =
    locale === 'zh-CN' ? '留空将保留现有密钥。' : 'Leave blank to keep the current key.'
  const clearExistingKeyLabel =
    locale === 'zh-CN' ? '清空当前密钥' : 'Clear the current API key'
  const savePendingLabel = locale === 'zh-CN' ? '保存中...' : 'Saving...'

  return (
    <div className="page-stack">
      <section className="page-hero">
        <div>
          <p className="eyebrow">{dashboardCopy.eyebrow}</p>
          <h1>{dashboardCopy.title}</h1>
          <p className="subtle-copy">{dashboardCopy.description}</p>
        </div>
      </section>

      <section className="metric-grid">
        <article className="metric-card">
          <span className="eyebrow">{dashboardCopy.metrics.sessions[0]}</span>
          <strong>{dashboard.summary.totalSessions}</strong>
          <p className="subtle-copy">{dashboardCopy.metrics.sessions[1]}</p>
        </article>
        <article className="metric-card">
          <span className="eyebrow">{dashboardCopy.metrics.presets[0]}</span>
          <strong>{dashboard.summary.totalPresets}</strong>
          <p className="subtle-copy">{dashboardCopy.metrics.presets[1]}</p>
        </article>
        <article className="metric-card">
          <span className="eyebrow">{dashboardCopy.metrics.crawls[0]}</span>
          <strong>{dashboard.summary.totalCrawlSessions}</strong>
          <p className="subtle-copy">{dashboardCopy.metrics.crawls[1]}</p>
        </article>
        <article className="metric-card">
          <span className="eyebrow">{dashboardCopy.metrics.videos[0]}</span>
          <strong>{dashboard.summary.totalVideos}</strong>
          <p className="subtle-copy">{dashboardCopy.metrics.videos[1]}</p>
        </article>
      </section>

      <SectionCard title={dashboardCopy.runtime.title} description={dashboardCopy.runtime.description}>
        <div className="runtime-grid">
          <article className="runtime-item">
            <div className="section-header">
              <div>
                <strong>{dashboardCopy.runtime.ocrTitle}</strong>
                <p className="subtle-copy">{dashboardCopy.runtime.ocrDescription}</p>
              </div>
              <StatusPill value={runtime.ocr.available ? 'active' : 'inactive'} locale={locale} />
            </div>
            <p className="subtle-copy">{runtime.ocr.detail}</p>
            <div className="inline-meta">
              <span className="tag">{dashboardCopy.runtime.commandLabel}: {runtime.ocr.command}</span>
              <span className="tag">{dashboardCopy.runtime.languageLabel}: {runtime.ocr.language}</span>
            </div>
            <form action={updateRuntimeSettingsAction} className="form-grid" style={{ marginTop: 12 }}>
              <input type="hidden" name="scope" value="ocr" />
              <div className="field">
                <label htmlFor="ocrCommand">{dashboardCopy.runtime.commandLabel}</label>
                <input id="ocrCommand" name="ocrCommand" defaultValue={runtimeSettings.ocrCommand ?? ''} />
              </div>
              <div className="field">
                <label htmlFor="ocrLanguage">{dashboardCopy.runtime.languageLabel}</label>
                <input id="ocrLanguage" name="ocrLanguage" defaultValue={runtimeSettings.ocrLanguage} />
              </div>
              <div className="action-row">
                <PendingSubmitButton className="secondary-button" pendingLabel={savePendingLabel}>
                  {locale === 'zh-CN' ? '保存 OCR 设置' : 'Save OCR settings'}
                </PendingSubmitButton>
              </div>
            </form>
          </article>

          <article className="runtime-item">
            <div className="section-header">
              <div>
                <strong>{dashboardCopy.runtime.localAiTitle}</strong>
                <p className="subtle-copy">{dashboardCopy.runtime.localAiDescription}</p>
              </div>
              <StatusPill value={runtime.ai.local.statusPillValue} locale={locale} />
            </div>
            <p className="subtle-copy">{runtime.ai.local.detail}</p>
            <div className="inline-meta">
              <span className="tag">{dashboardCopy.runtime.endpointLabel}: {runtime.ai.local.endpoint ?? '—'}</span>
              <span className="tag">{dashboardCopy.runtime.modelLabel}: {runtime.ai.local.model ?? '—'}</span>
              <span className="tag">
                {locale === 'zh-CN'
                  ? runtime.ai.local.configured
                    ? '状态: 已配置，待探测'
                    : '状态: 未配置'
                  : runtime.ai.local.configured
                    ? 'State: configured, not yet verified'
                    : 'State: not configured'}
              </span>
              <span className="tag">{dashboardCopy.runtime.apiKeyLabel}: {runtime.ai.local.hasApiKey ? dashboardCopy.runtime.ready : dashboardCopy.runtime.missing}</span>
            </div>
            <form action={updateRuntimeSettingsAction} className="form-grid" style={{ marginTop: 12 }}>
              <input type="hidden" name="scope" value="local_ai" />
              <div className="field">
                <label htmlFor="localAiLabel">{locale === 'zh-CN' ? '显示名称' : 'Label'}</label>
                <input id="localAiLabel" name="label" defaultValue={runtimeSettings.localAiLabel ?? ''} />
              </div>
              <div className="field">
                <label htmlFor="localAiEndpoint">{dashboardCopy.runtime.endpointLabel}</label>
                <input id="localAiEndpoint" name="endpoint" defaultValue={runtimeSettings.localAiEndpoint ?? ''} />
              </div>
              <div className="field">
                <label htmlFor="localAiModel">{dashboardCopy.runtime.modelLabel}</label>
                <input id="localAiModel" name="model" defaultValue={runtimeSettings.localAiModel ?? ''} />
              </div>
              <div className="field">
                <label htmlFor="localAiApiKey">{dashboardCopy.runtime.apiKeyLabel}</label>
                <input id="localAiApiKey" name="apiKey" type="password" defaultValue="" autoComplete="new-password" />
                <p className="subtle-copy">
                  {locale === 'zh-CN' ? '密钥状态：' : 'API key status: '}
                  {runtimeSettings.hasLocalAiApiKey ? configuredStatusLabel : missingStatusLabel}
                </p>
                <p className="subtle-copy">{keepExistingKeyHint}</p>
              </div>
              <div className="field">
                <label>
                  <input type="checkbox" name="clearApiKey" value="on" /> {clearExistingKeyLabel}
                </label>
              </div>
              <div className="action-row">
                <PendingSubmitButton className="secondary-button" pendingLabel={savePendingLabel}>
                  {locale === 'zh-CN' ? '保存本地 AI 设置' : 'Save local AI settings'}
                </PendingSubmitButton>
              </div>
            </form>
          </article>

          <article className="runtime-item">
            <div className="section-header">
              <div>
                <strong>{dashboardCopy.runtime.cloudAiTitle}</strong>
                <p className="subtle-copy">{dashboardCopy.runtime.cloudAiDescription}</p>
              </div>
              <StatusPill value={runtime.ai.cloud.statusPillValue} locale={locale} />
            </div>
            <p className="subtle-copy">{runtime.ai.cloud.detail}</p>
            <div className="inline-meta">
              <span className="tag">{dashboardCopy.runtime.endpointLabel}: {runtime.ai.cloud.endpoint ?? '—'}</span>
              <span className="tag">{dashboardCopy.runtime.modelLabel}: {runtime.ai.cloud.model ?? '—'}</span>
              <span className="tag">
                {locale === 'zh-CN'
                  ? runtime.ai.cloud.configured
                    ? '状态: 已配置，待探测'
                    : '状态: 未配置'
                  : runtime.ai.cloud.configured
                    ? 'State: configured, not yet verified'
                    : 'State: not configured'}
              </span>
              <span className="tag">{dashboardCopy.runtime.apiKeyLabel}: {runtime.ai.cloud.hasApiKey ? dashboardCopy.runtime.ready : dashboardCopy.runtime.missing}</span>
            </div>
            <form action={updateRuntimeSettingsAction} className="form-grid" style={{ marginTop: 12 }}>
              <input type="hidden" name="scope" value="cloud_ai" />
              <div className="field">
                <label htmlFor="cloudAiLabel">{locale === 'zh-CN' ? '显示名称' : 'Label'}</label>
                <input id="cloudAiLabel" name="label" defaultValue={runtimeSettings.cloudAiLabel ?? ''} />
              </div>
              <div className="field">
                <label htmlFor="cloudAiEndpoint">{dashboardCopy.runtime.endpointLabel}</label>
                <input id="cloudAiEndpoint" name="endpoint" defaultValue={runtimeSettings.cloudAiEndpoint ?? ''} />
              </div>
              <div className="field">
                <label htmlFor="cloudAiModel">{dashboardCopy.runtime.modelLabel}</label>
                <input id="cloudAiModel" name="model" defaultValue={runtimeSettings.cloudAiModel ?? ''} />
              </div>
              <div className="field">
                <label htmlFor="cloudAiApiKey">{dashboardCopy.runtime.apiKeyLabel}</label>
                <input id="cloudAiApiKey" name="apiKey" type="password" defaultValue="" autoComplete="new-password" />
                <p className="subtle-copy">
                  {locale === 'zh-CN' ? '密钥状态：' : 'API key status: '}
                  {runtimeSettings.hasCloudAiApiKey ? configuredStatusLabel : missingStatusLabel}
                </p>
                <p className="subtle-copy">{keepExistingKeyHint}</p>
              </div>
              <div className="field">
                <label>
                  <input type="checkbox" name="clearApiKey" value="on" /> {clearExistingKeyLabel}
                </label>
              </div>
              <div className="action-row">
                <PendingSubmitButton className="secondary-button" pendingLabel={savePendingLabel}>
                  {locale === 'zh-CN' ? '保存云端 AI 设置' : 'Save cloud AI settings'}
                </PendingSubmitButton>
              </div>
            </form>
          </article>
        </div>

        <AiProbePanel
          locale={locale}
          copy={{
            title: dashboardCopy.runtime.probeTitle,
            description: dashboardCopy.runtime.probeDescription,
            buttonIdle: dashboardCopy.runtime.probeButtonIdle,
            buttonPending: dashboardCopy.runtime.probeButtonPending,
            notRun: dashboardCopy.runtime.probeNotRun,
            generatedAt: dashboardCopy.runtime.probeGeneratedAt,
            latency: dashboardCopy.runtime.probeLatency,
            vision: dashboardCopy.runtime.probeVision,
            mode: dashboardCopy.runtime.probeMode,
            success: dashboardCopy.runtime.probeSuccess,
            failure: dashboardCopy.runtime.probeFailure,
            unavailable: dashboardCopy.runtime.probeUnavailable,
            rawPreview: dashboardCopy.runtime.probeRawPreview,
            detail: dashboardCopy.runtime.probeDetail,
            textOnly: dashboardCopy.runtime.probeTextOnly,
            visionMode: dashboardCopy.runtime.probeVisionMode,
            model: dashboardCopy.runtime.modelLabel,
            ready: dashboardCopy.runtime.ready,
            missing: dashboardCopy.runtime.missing,
          }}
        />
      </SectionCard>

      <section className="two-column">
        <SectionCard
          title={dashboardCopy.recentRuns.title}
          description={dashboardCopy.recentRuns.description}
        >
          {dashboard.crawlSessions.length === 0 ? (
            <div className="empty-state">
              <p>{dashboardCopy.recentRuns.empty}</p>
              <p className="subtle-copy">{dashboardCopy.recentRuns.emptyHint}</p>
            </div>
          ) : (
            <div className="stack-list">
              {dashboard.crawlSessions.map((crawlSession) => (
                <article key={crawlSession.id} className="stack-item">
                  <div className="section-header">
                    <div>
                      <strong>{crawlSession.keywordText}</strong>
                      <p className="subtle-copy">
                        {common.session}: {crawlSession.sessionProfileName ?? common.unknown} · {common.preset}:{' '}
                        {crawlSession.presetName ?? common.none}
                      </p>
                    </div>
                    <StatusPill value={crawlSession.status} locale={locale} />
                  </div>
                  <p className="subtle-copy">
                    {crawlSession.progressNote ?? dashboardCopy.recentRuns.noProgress}
                  </p>
                </article>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={dashboardCopy.reviewQueue.title}
          description={dashboardCopy.reviewQueue.description}
        >
          {reviewQueue.length === 0 ? (
            <div className="empty-state">
              <p>{dashboardCopy.reviewQueue.empty}</p>
              <p className="subtle-copy">{dashboardCopy.reviewQueue.emptyHint}</p>
            </div>
          ) : (
            <div className="table-grid">
              <div className="table-row-header">
                {dashboardCopy.reviewQueue.columns.map((column) => (
                  <span key={column}>{column}</span>
                ))}
              </div>
              {reviewQueue.map((video) => (
                <article key={video.id} className="table-row video-row">
                  <div>
                    <strong>{video.authorHandle ? `@${video.authorHandle}` : video.platformVideoId}</strong>
                    <p className="subtle-copy">{video.caption ?? dashboardCopy.reviewQueue.noCaption}</p>
                    <div className="inline-meta">
                      <span className="tag">
                        {common.duration}: {video.durationSeconds ?? '—'}s
                      </span>
                      <StatusPill value={video.lastAccessState} locale={locale} />
                    </div>
                  </div>
                  <div>
                    <p>
                      {common.views}: {formatMetric(video.latestSnapshot?.viewCount ?? null)}
                    </p>
                    <p>
                      {common.likes}: {formatMetric(video.latestSnapshot?.likeCount ?? null)}
                    </p>
                    <p>
                      {common.comments}: {formatMetric(video.latestSnapshot?.commentCount ?? null)}
                    </p>
                  </div>
                  <div>
                    <p>
                      {dashboardCopy.reviewQueue.viewDelta}: {formatMetric(video.growth.viewDelta)}
                    </p>
                    <p>
                      {common.ratio}: {video.growth.viewRatio ?? '—'}
                    </p>
                    <p>
                      {dashboardCopy.reviewQueue.commentDelta}: {formatMetric(video.growth.commentDelta)}
                    </p>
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
                  </div>
                </article>
              ))}
            </div>
          )}
        </SectionCard>
      </section>
    </div>
  )
}






