'use client'

import { useState } from 'react'

import { PendingSubmitButton } from '@/components/pending-submit-button'
import { StatusPill } from '@/components/status-pill'
import type { Locale } from '@/lib/i18n'
import type { RuntimeReadiness } from '@/lib/runtime-readiness'

type AiProviderKey = 'local' | 'cloud'
type ProbeKind = 'connectivity' | 'vision'

interface ProbeResult {
  success: boolean
  providerMode: AiProviderKey
  providerLabel: string | null
  resolvedEndpoint: string | null
  model: string | null
  latencyMs: number | null
  visionSupported: boolean | null
  detail: string
  rawPreview: string | null
}

interface ProbeResponse {
  generatedAt: string
  provider: AiProviderKey
  kind: ProbeKind
  result: ProbeResult
}

interface OcrStatusResponse {
  generatedAt: string
  ocr: RuntimeReadiness['ocr']
}

type ProbeSnapshot = {
  generatedAt: string
  result: ProbeResult
}

type OcrSnapshot = {
  generatedAt: string | null
  result: RuntimeReadiness['ocr']
}

type ProbeState = Record<AiProviderKey, Record<ProbeKind, ProbeSnapshot | null>>
type ProbeErrors = Record<AiProviderKey, Record<ProbeKind, string | null>>
type PendingProbeState = Record<AiProviderKey, Record<ProbeKind, boolean>>

interface RuntimeCopy {
  title: string
  description: string
  ocrTitle: string
  ocrDescription: string
  localAiTitle: string
  localAiDescription: string
  cloudAiTitle: string
  cloudAiDescription: string
  commandLabel: string
  languageLabel: string
  endpointLabel: string
  modelLabel: string
  apiKeyLabel: string
  ready: string
  missing: string
}

interface ProviderSettingsView {
  label: string | null
  endpoint: string | null
  model: string | null
  hasSecret: boolean
}

interface RuntimeSettingsView {
  ocrCommand: string | null
  ocrLanguage: string
  localAi: ProviderSettingsView
  cloudAi: ProviderSettingsView
}

interface RuntimeReadinessPanelProps {
  locale: Locale
  runtime: RuntimeReadiness
  settingsView: RuntimeSettingsView
  copy: RuntimeCopy
  settingsAction: (formData: FormData) => void | Promise<void>
  configuredStatusLabel: string
  missingStatusLabel: string
  keepExistingKeyHint: string
  clearExistingKeyLabel: string
  savePendingLabel: string
}

function getUiCopy(locale: Locale) {
  return locale === 'zh-CN'
    ? {
        refreshOcr: '刷新 OCR 状态',
        testLocal: '测试本地 AI',
        testCloud: '测试云端 AI',
        refreshLocalConnectivity: '刷新本地连通',
        refreshCloudConnectivity: '刷新云端连通',
        connectivityModule: '连通检测',
        visionModule: '视觉测试',
        connectivityStatus: '连通状态',
        visionStatus: '视觉测试',
        ocrStatus: 'OCR 状态',
        updatedAt: '更新时间',
        status: '状态',
        reason: '原因',
        waiting: '检查中...',
        notTested: '尚未运行本轮测试。',
        ocrNotRefreshed: '尚未刷新本轮状态',
        success: '可用',
        failure: '失败',
        rawPreview: '原始返回预览',
        detail: '详情',
        mode: '模式',
        latency: '延迟',
        vision: '视觉支持',
        visionTextOnly: '文本证据',
        visionEnabled: '视觉分析',
        unavailable: '未知',
        configuredPendingProbe: '已配置，待检测',
        configuredReady: '已配置，可用',
        configuredFailed: '已配置，失败',
        notConfigured: '未配置',
        openRuntimeSettings: '展开运行配置',
        maskedConfigured: '•••••••• 已配置',
        keepSecretPlaceholder: '留空保持现有密钥',
      }
    : {
        refreshOcr: 'Refresh OCR status',
        testLocal: 'Test local AI',
        testCloud: 'Test cloud AI',
        refreshLocalConnectivity: 'Refresh local connection',
        refreshCloudConnectivity: 'Refresh cloud connection',
        connectivityModule: 'Connection check',
        visionModule: 'Vision test',
        connectivityStatus: 'Connection',
        visionStatus: 'Vision test',
        ocrStatus: 'OCR status',
        updatedAt: 'Updated',
        status: 'Status',
        reason: 'Reason',
        waiting: 'Checking...',
        notTested: 'Not tested in this view yet.',
        ocrNotRefreshed: 'Not refreshed in this view yet.',
        success: 'Ready',
        failure: 'Failed',
        rawPreview: 'Raw preview',
        detail: 'Detail',
        mode: 'Mode',
        latency: 'Latency',
        vision: 'Vision',
        visionTextOnly: 'Text evidence',
        visionEnabled: 'Vision analysis',
        unavailable: 'Unknown',
        configuredPendingProbe: 'Configured, pending check',
        configuredReady: 'Configured, ready',
        configuredFailed: 'Configured, failed',
        notConfigured: 'Not configured',
        openRuntimeSettings: 'Open runtime settings',
        maskedConfigured: '•••••••• Configured',
        keepSecretPlaceholder: 'Leave blank to keep the current key',
      }
}

function formatDateTime(locale: Locale, value: string) {
  return new Intl.DateTimeFormat(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(new Date(value))
}

function createPendingProbeState(): PendingProbeState {
  return {
    local: { connectivity: false, vision: false },
    cloud: { connectivity: false, vision: false },
  }
}

function summarizeProbeReason(locale: Locale, reason: string) {
  const normalized = reason.trim().replace(/\s+/g, ' ')
  const lower = normalized.toLowerCase()

  if (/401|403|unauthori[sz]ed|forbidden|api key|token|auth/.test(lower)) {
    return locale === 'zh-CN' ? '401 / 认证失败' : '401 / Authentication failed'
  }

  if (/econnrefused|enotfound|econnreset|timeout|network|fetch failed|unreachable|connect/.test(lower)) {
    return locale === 'zh-CN' ? '服务不可达' : 'Service unreachable'
  }

  if (/model|404|not found/.test(lower)) {
    return locale === 'zh-CN' ? '模型或接口不可用' : 'Model or endpoint unavailable'
  }

  if (!normalized) {
    return locale === 'zh-CN' ? '请求失败' : 'Request failed'
  }

  return normalized.length > 96 ? `${normalized.slice(0, 96)}...` : normalized
}

export function RuntimeReadinessPanel({
  locale,
  runtime,
  settingsView,
  copy,
  settingsAction,
  configuredStatusLabel,
  missingStatusLabel,
  keepExistingKeyHint,
  clearExistingKeyLabel,
  savePendingLabel,
}: RuntimeReadinessPanelProps) {
  const ui = getUiCopy(locale)
  const [isRefreshingOcr, setIsRefreshingOcr] = useState(false)
  const [ocrSnapshot, setOcrSnapshot] = useState<OcrSnapshot>({
    generatedAt: null,
    result: runtime.ocr,
  })
  const [ocrError, setOcrError] = useState<string | null>(null)
  const [pendingProbes, setPendingProbes] = useState<PendingProbeState>(() => createPendingProbeState())
  const [probeResults, setProbeResults] = useState<ProbeState>({
    local: { connectivity: null, vision: null },
    cloud: { connectivity: null, vision: null },
  })
  const [probeErrors, setProbeErrors] = useState<ProbeErrors>({
    local: { connectivity: null, vision: null },
    cloud: { connectivity: null, vision: null },
  })
  const ocrAvailable = ocrError ? false : ocrSnapshot.result.available

  async function runProviderProbe(provider: AiProviderKey, kind: ProbeKind) {
    setPendingProbes((current) => ({
      ...current,
      [provider]: { ...current[provider], [kind]: true },
    }))
    setProbeErrors((current) => ({
      ...current,
      [provider]: { ...current[provider], [kind]: null },
    }))

    try {
      const response = await fetch(`/api/ai-probe?provider=${provider}&kind=${kind}`, {
        method: 'GET',
        cache: 'no-store',
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const json = (await response.json()) as ProbeResponse
      setProbeResults((current) => ({
        ...current,
        [provider]: {
          ...current[provider],
          [kind]: {
            generatedAt: json.generatedAt,
            result: json.result,
          },
        },
      }))
    } catch (error) {
      setProbeErrors((current) => ({
        ...current,
        [provider]: {
          ...current[provider],
          [kind]: error instanceof Error ? error.message : ui.failure,
        },
      }))
    } finally {
      setPendingProbes((current) => ({
        ...current,
        [provider]: { ...current[provider], [kind]: false },
      }))
    }
  }

  async function refreshOcrStatus() {
    setIsRefreshingOcr(true)
    setOcrError(null)

    try {
      const response = await fetch('/api/runtime-readiness/ocr', {
        method: 'GET',
        cache: 'no-store',
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const json = (await response.json()) as OcrStatusResponse
      setOcrSnapshot({
        generatedAt: json.generatedAt,
        result: json.ocr,
      })
    } catch (error) {
      setOcrError(error instanceof Error ? error.message : ui.failure)
    } finally {
      setIsRefreshingOcr(false)
    }
  }

  return (
    <div className="runtime-readiness-panel" data-testid="runtime-readiness-panel">
      <div className="section-header">
        <div>
          <strong>{copy.title}</strong>
          <p className="subtle-copy">{copy.description}</p>
        </div>
      </div>

      <div className="runtime-readiness-grid">
        <article className="runtime-item runtime-readiness-card">
          <div className="section-header">
            <div>
              <strong>{copy.ocrTitle}</strong>
              <p className="subtle-copy">{copy.ocrDescription}</p>
            </div>
            <StatusPill value={ocrAvailable ? 'active' : 'inactive'} locale={locale} />
          </div>
          <div className="runtime-readiness-meta">
            <span>{copy.commandLabel}: {ocrSnapshot.result.command}</span>
            <span>{copy.languageLabel}: {ocrSnapshot.result.language}</span>
          </div>
          <div className="runtime-readiness-status-block">
            <span className={`runtime-readiness-status-line ${ocrAvailable ? 'status-success' : 'status-danger'}`}>
              {ui.ocrStatus}: {ocrAvailable ? ui.success : ui.failure}
            </span>
            <span>{ui.updatedAt}: {ocrSnapshot.generatedAt ? formatDateTime(locale, ocrSnapshot.generatedAt) : ui.ocrNotRefreshed}</span>
            <span>{ui.reason}: {ocrError ? summarizeProbeReason(locale, ocrError) : summarizeProbeReason(locale, ocrSnapshot.result.detail)}</span>
          </div>
          <button
            type="button"
            className="secondary-button runtime-readiness-wide-action"
            onClick={refreshOcrStatus}
            disabled={isRefreshingOcr}
            data-testid="runtime-ocr-refresh-button"
          >
            {isRefreshingOcr ? ui.waiting : ui.refreshOcr}
          </button>
        </article>

        <ProviderCard
          provider="local"
          title={copy.localAiTitle}
          description={copy.localAiDescription}
          runtime={runtime.ai.local}
          settings={settingsView.localAi}
          locale={locale}
          copy={copy}
          ui={ui}
          pendingProbes={pendingProbes.local}
          probeResults={probeResults.local}
          probeErrors={probeErrors.local}
          onProbe={runProviderProbe}
        />

        <ProviderCard
          provider="cloud"
          title={copy.cloudAiTitle}
          description={copy.cloudAiDescription}
          runtime={runtime.ai.cloud}
          settings={settingsView.cloudAi}
          locale={locale}
          copy={copy}
          ui={ui}
          pendingProbes={pendingProbes.cloud}
          probeResults={probeResults.cloud}
          probeErrors={probeErrors.cloud}
          onProbe={runProviderProbe}
        />
      </div>

      <details className="runtime-settings-details">
        <summary>{ui.openRuntimeSettings}</summary>
        <div className="runtime-settings-grid">
          <OcrSettingsForm
            locale={locale}
            copy={copy}
            settingsView={settingsView}
            settingsAction={settingsAction}
            savePendingLabel={savePendingLabel}
          />
          <ProviderSettingsForm
            provider="local"
            locale={locale}
            copy={copy}
            settings={settingsView.localAi}
            settingsAction={settingsAction}
            configuredStatusLabel={configuredStatusLabel}
            missingStatusLabel={missingStatusLabel}
            keepExistingKeyHint={keepExistingKeyHint}
            clearExistingKeyLabel={clearExistingKeyLabel}
            savePendingLabel={savePendingLabel}
            secretPlaceholder={ui.keepSecretPlaceholder}
          />
          <ProviderSettingsForm
            provider="cloud"
            locale={locale}
            copy={copy}
            settings={settingsView.cloudAi}
            settingsAction={settingsAction}
            configuredStatusLabel={configuredStatusLabel}
            missingStatusLabel={missingStatusLabel}
            keepExistingKeyHint={keepExistingKeyHint}
            clearExistingKeyLabel={clearExistingKeyLabel}
            savePendingLabel={savePendingLabel}
            secretPlaceholder={ui.keepSecretPlaceholder}
          />
        </div>
      </details>
    </div>
  )
}

function ProviderCard({
  provider,
  title,
  description,
  runtime,
  settings,
  locale,
  copy,
  ui,
  pendingProbes,
  probeResults,
  probeErrors,
  onProbe,
}: {
  provider: AiProviderKey
  title: string
  description: string
  runtime: RuntimeReadiness['ai']['local']
  settings: {
    label: string | null
    endpoint: string | null
    model: string | null
    hasSecret: boolean
  }
  locale: Locale
  copy: RuntimeCopy
  ui: ReturnType<typeof getUiCopy>
  pendingProbes: Record<ProbeKind, boolean>
  probeResults: Record<ProbeKind, ProbeSnapshot | null>
  probeErrors: Record<ProbeKind, string | null>
  onProbe: (provider: AiProviderKey, kind: ProbeKind) => Promise<void>
}) {
  const testLabel = provider === 'local' ? ui.testLocal : ui.testCloud
  const connectivityLabel = provider === 'local' ? ui.refreshLocalConnectivity : ui.refreshCloudConnectivity
  const providerStatusLabel = getProviderStatusLabel(runtime.configured, probeResults, probeErrors, ui)

  return (
    <article className="runtime-item runtime-readiness-card">
      <div className="section-header">
        <div>
          <strong>{title}</strong>
          <p className="subtle-copy">{description}</p>
        </div>
        <StatusPill value={runtime.statusPillValue} locale={locale} />
      </div>
      <div className="runtime-readiness-meta">
        <span>{copy.endpointLabel}: {runtime.endpoint ?? '-'}</span>
        <span>{copy.modelLabel}: {runtime.model ?? '-'}</span>
        <span>{ui.status}: {providerStatusLabel}</span>
        <span>{copy.apiKeyLabel}: {settings.hasSecret ? ui.maskedConfigured : copy.missing}</span>
      </div>
      <div className="runtime-readiness-probe-modules">
        <ProviderProbeModule
          provider={provider}
          kind="connectivity"
          title={ui.connectivityModule}
          buttonLabel={connectivityLabel}
          pendingLabel={ui.waiting}
          isPending={pendingProbes.connectivity}
          result={probeResults.connectivity?.result ?? null}
          error={probeErrors.connectivity}
          generatedAt={probeResults.connectivity?.generatedAt ?? null}
          locale={locale}
          copy={ui}
          onProbe={onProbe}
        />
        <ProviderProbeModule
          provider={provider}
          kind="vision"
          title={ui.visionModule}
          buttonLabel={testLabel}
          pendingLabel={ui.waiting}
          isPending={pendingProbes.vision}
          result={probeResults.vision?.result ?? null}
          error={probeErrors.vision}
          generatedAt={probeResults.vision?.generatedAt ?? null}
          locale={locale}
          copy={ui}
          onProbe={onProbe}
        />
      </div>
    </article>
  )
}

function getProviderStatusLabel(
  configured: boolean,
  probeResults: Record<ProbeKind, ProbeSnapshot | null>,
  probeErrors: Record<ProbeKind, string | null>,
  ui: ReturnType<typeof getUiCopy>,
) {
  if (!configured) {
    return ui.notConfigured
  }

  if (
    probeErrors.connectivity ||
    probeErrors.vision ||
    probeResults.connectivity?.result.success === false ||
    probeResults.vision?.result.success === false
  ) {
    return ui.configuredFailed
  }

  if (probeResults.connectivity?.result.success || probeResults.vision?.result.success) {
    return ui.configuredReady
  }

  return ui.configuredPendingProbe
}

function ProviderProbeModule({
  provider,
  kind,
  title,
  buttonLabel,
  pendingLabel,
  isPending,
  result,
  error,
  generatedAt,
  locale,
  copy,
  onProbe,
}: {
  provider: AiProviderKey
  kind: ProbeKind
  title: string
  buttonLabel: string
  pendingLabel: string
  isPending: boolean
  result: ProbeResult | null
  error: string | null
  generatedAt: string | null
  locale: Locale
  copy: ReturnType<typeof getUiCopy>
  onProbe: (provider: AiProviderKey, kind: ProbeKind) => Promise<void>
}) {
  return (
    <section className="runtime-readiness-probe-module" data-testid={`runtime-${provider}-${kind}-module`}>
      <div className="runtime-readiness-module-header">
        <strong>{title}</strong>
        <button
          type="button"
          className="secondary-button"
          disabled={isPending}
          data-testid={`runtime-${provider}-${kind}-button`}
          onClick={() => onProbe(provider, kind)}
        >
          {isPending ? pendingLabel : buttonLabel}
        </button>
      </div>
      <ProviderProbeStatus
        locale={locale}
        copy={copy}
        kind={kind}
        label={kind === 'connectivity' ? copy.connectivityStatus : copy.visionStatus}
        result={result}
        error={error}
        generatedAt={generatedAt}
      />
    </section>
  )
}

function OcrSettingsForm({
  locale,
  copy,
  settingsView,
  settingsAction,
  savePendingLabel,
}: {
  locale: Locale
  copy: RuntimeCopy
  settingsView: RuntimeSettingsView
  settingsAction: (formData: FormData) => void | Promise<void>
  savePendingLabel: string
}) {
  return (
    <article className="runtime-settings-card">
      <strong>{copy.ocrTitle}</strong>
      <form action={settingsAction} className="form-grid" style={{ marginTop: 12 }}>
        <input type="hidden" name="scope" value="ocr" />
        <div className="field">
          <label htmlFor="ocrCommand">{copy.commandLabel}</label>
          <input id="ocrCommand" name="ocrCommand" defaultValue={settingsView.ocrCommand ?? ''} />
        </div>
        <div className="field">
          <label htmlFor="ocrLanguage">{copy.languageLabel}</label>
          <input id="ocrLanguage" name="ocrLanguage" defaultValue={settingsView.ocrLanguage} />
        </div>
        <div className="action-row">
          <PendingSubmitButton className="secondary-button" pendingLabel={savePendingLabel}>
            {locale === 'zh-CN' ? '保存 OCR 设置' : 'Save OCR settings'}
          </PendingSubmitButton>
        </div>
      </form>
    </article>
  )
}

function ProviderSettingsForm({
  provider,
  locale,
  copy,
  settings,
  settingsAction,
  configuredStatusLabel,
  missingStatusLabel,
  keepExistingKeyHint,
  clearExistingKeyLabel,
  savePendingLabel,
  secretPlaceholder,
}: {
  provider: AiProviderKey
  locale: Locale
  copy: RuntimeCopy
  settings: ProviderSettingsView
  settingsAction: (formData: FormData) => void | Promise<void>
  configuredStatusLabel: string
  missingStatusLabel: string
  keepExistingKeyHint: string
  clearExistingKeyLabel: string
  savePendingLabel: string
  secretPlaceholder: string
}) {
  const inputPrefix = provider === 'local' ? 'localAi' : 'cloudAi'
  const scope = provider === 'local' ? 'local_ai' : 'cloud_ai'

  return (
    <article className="runtime-settings-card">
      <strong>{provider === 'local' ? copy.localAiTitle : copy.cloudAiTitle}</strong>
      <form action={settingsAction} className="form-grid" style={{ marginTop: 12 }}>
        <input type="hidden" name="scope" value={scope} />
        <div className="field">
          <label htmlFor={`${inputPrefix}Label`}>{locale === 'zh-CN' ? '显示名称' : 'Label'}</label>
          <input id={`${inputPrefix}Label`} name="label" defaultValue={settings.label ?? ''} />
        </div>
        <div className="field">
          <label htmlFor={`${inputPrefix}Endpoint`}>{copy.endpointLabel}</label>
          <input id={`${inputPrefix}Endpoint`} name="endpoint" defaultValue={settings.endpoint ?? ''} />
        </div>
        <div className="field">
          <label htmlFor={`${inputPrefix}Model`}>{copy.modelLabel}</label>
          <input id={`${inputPrefix}Model`} name="model" defaultValue={settings.model ?? ''} />
        </div>
        <div className="field">
          <label htmlFor={`${inputPrefix}Secret`}>{copy.apiKeyLabel}</label>
          <input
            id={`${inputPrefix}Secret`}
            name="apiKey"
            type="password"
            defaultValue=""
            placeholder={secretPlaceholder}
            autoComplete="new-password"
          />
          <p className="subtle-copy">
            {locale === 'zh-CN' ? '密钥状态：' : 'API key status: '}
            {settings.hasSecret ? configuredStatusLabel : missingStatusLabel}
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
            {provider === 'local'
              ? locale === 'zh-CN'
                ? '保存本地 AI 设置'
                : 'Save local AI settings'
              : locale === 'zh-CN'
                ? '保存云端 AI 设置'
                : 'Save cloud AI settings'}
          </PendingSubmitButton>
        </div>
      </form>
    </article>
  )
}

function ProviderProbeStatus({
  locale,
  copy,
  kind,
  label,
  result,
  error,
  generatedAt,
}: {
  locale: Locale
  copy: ReturnType<typeof getUiCopy>
  kind: ProbeKind
  label: string
  result: ProbeResult | null
  error: string | null
  generatedAt: string | null
}) {
  if (error) {
    return (
      <div className="runtime-readiness-status-block">
        <span className="runtime-readiness-status-line status-danger">{label}: {copy.failure}</span>
        <span>{copy.reason}: {summarizeProbeReason(locale, error)}</span>
      </div>
    )
  }

  if (!result || !generatedAt) {
    return (
      <div className="runtime-readiness-status-block">
        <span>{label}: {copy.notTested}</span>
      </div>
    )
  }

  const modeLabel = result.providerLabel ?? result.providerMode
  const visionLabel =
    result.visionSupported == null ? copy.unavailable : result.visionSupported ? copy.success : copy.failure

  return (
    <div className="runtime-readiness-status-block">
      <span className={`runtime-readiness-status-line ${result.success ? 'status-success' : 'status-danger'}`}>
        {label}: {result.success ? copy.success : copy.failure}
      </span>
      <span>{copy.updatedAt}: {formatDateTime(locale, generatedAt)}</span>
      <span>{copy.mode}: {modeLabel}</span>
      <span>{copy.latency}: {result.latencyMs ?? '-'} ms</span>
      {kind === 'vision' ? <span>{copy.vision}: {visionLabel}</span> : null}
      <span>{copy.reason}: {summarizeProbeReason(locale, result.detail)}</span>
      {result.rawPreview ? (
        <details className="runtime-readiness-preview">
          <summary>{copy.rawPreview}</summary>
          <pre>{result.rawPreview}</pre>
        </details>
      ) : null}
    </div>
  )
}
