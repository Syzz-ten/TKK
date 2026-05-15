import { RuntimeReadinessPanel } from '@/components/runtime-readiness-panel'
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
  const runtimeSettingsView = {
    ocrCommand: runtimeSettings.ocrCommand,
    ocrLanguage: runtimeSettings.ocrLanguage,
    localAi: {
      label: runtimeSettings.localAiLabel,
      endpoint: runtimeSettings.localAiEndpoint,
      model: runtimeSettings.localAiModel,
      hasSecret: runtimeSettings.hasLocalAiApiKey,
    },
    cloudAi: {
      label: runtimeSettings.cloudAiLabel,
      endpoint: runtimeSettings.cloudAiEndpoint,
      model: runtimeSettings.cloudAiModel,
      hasSecret: runtimeSettings.hasCloudAiApiKey,
    },
  }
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
        <RuntimeReadinessPanel
          locale={locale}
          runtime={runtime}
          settingsView={runtimeSettingsView}
          settingsAction={updateRuntimeSettingsAction}
          configuredStatusLabel={configuredStatusLabel}
          missingStatusLabel={missingStatusLabel}
          keepExistingKeyHint={keepExistingKeyHint}
          clearExistingKeyLabel={clearExistingKeyLabel}
          savePendingLabel={savePendingLabel}
          copy={{
            title: dashboardCopy.runtime.probeTitle,
            description: dashboardCopy.runtime.probeDescription,
            ocrTitle: dashboardCopy.runtime.ocrTitle,
            ocrDescription: dashboardCopy.runtime.ocrDescription,
            localAiTitle: dashboardCopy.runtime.localAiTitle,
            localAiDescription: dashboardCopy.runtime.localAiDescription,
            cloudAiTitle: dashboardCopy.runtime.cloudAiTitle,
            cloudAiDescription: dashboardCopy.runtime.cloudAiDescription,
            commandLabel: dashboardCopy.runtime.commandLabel,
            languageLabel: dashboardCopy.runtime.languageLabel,
            endpointLabel: dashboardCopy.runtime.endpointLabel,
            modelLabel: dashboardCopy.runtime.modelLabel,
            apiKeyLabel: dashboardCopy.runtime.apiKeyLabel,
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


