'use client'

import { useState } from 'react'

import { StatusPill } from '@/components/status-pill'
import type { Locale } from '@/lib/i18n'

interface ProbeResult {
  success: boolean
  providerMode: 'local' | 'cloud'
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
  local: ProbeResult
  cloud: ProbeResult
}

export function AiProbePanel({
  locale,
  copy,
}: {
  locale: Locale
  copy: {
    title: string
    description: string
    buttonIdle: string
    buttonPending: string
    notRun: string
    generatedAt: string
    latency: string
    vision: string
    mode: string
    success: string
    failure: string
    unavailable: string
    rawPreview: string
    detail: string
    textOnly: string
    visionMode: string
    model: string
    ready: string
    missing: string
  }
}) {
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ProbeResponse | null>(null)

  async function runProbe() {
    setIsLoading(true)
    setError(null)

    try {
      const response = await fetch('/api/ai-probe', {
        method: 'GET',
        cache: 'no-store',
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const json = (await response.json()) as ProbeResponse
      setResult(json)
    } catch (probeError) {
      setError(probeError instanceof Error ? probeError.message : locale === 'zh-CN' ? '未知探测错误' : 'Unknown probe error')
    } finally {
      setIsLoading(false)
    }
  }

  const generatedAt = result
    ? new Intl.DateTimeFormat(locale === 'zh-CN' ? 'zh-CN' : 'en', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      }).format(new Date(result.generatedAt))
    : null

  return (
    <div className="probe-panel">
      <div className="section-header probe-panel-header">
        <div>
          <strong>{copy.title}</strong>
          <p className="subtle-copy">{copy.description}</p>
        </div>
        <button type="button" className="secondary-button" onClick={runProbe} disabled={isLoading}>
          {isLoading ? copy.buttonPending : copy.buttonIdle}
        </button>
      </div>

      {error ? (
        <div className="empty-state">
          <p>{copy.failure}</p>
          <p className="subtle-copy">{error}</p>
        </div>
      ) : null}

      {!result ? (
        <div className="empty-state">
          <p>{copy.notRun}</p>
        </div>
      ) : (
        <div className="probe-results">
          <p className="subtle-copy">
            {copy.generatedAt}: {generatedAt}
          </p>
          {[result.local, result.cloud].map((probe) => {
            const statusValue = probe.success ? 'active' : 'failed'
            const modeLabel = probe.visionSupported === true ? copy.visionMode : copy.textOnly
            const visionLabel =
              probe.visionSupported === null ? copy.unavailable : probe.visionSupported ? copy.ready : copy.missing

            return (
              <article key={probe.providerMode} className="runtime-item probe-result-item">
                <div className="section-header">
                  <div>
                    <strong>{probe.providerLabel ?? probe.providerMode}</strong>
                    <p className="subtle-copy">{probe.resolvedEndpoint ?? '—'}</p>
                  </div>
                  <StatusPill value={statusValue} locale={locale} />
                </div>
                <div className="inline-meta">
                  <span className="tag">{copy.mode}: {modeLabel}</span>
                  <span className="tag">{copy.latency}: {probe.latencyMs ?? '—'} ms</span>
                  <span className="tag">{copy.vision}: {visionLabel}</span>
                  <span className="tag">{copy.model}: {probe.model ?? '—'}</span>
                </div>
                <p className="subtle-copy probe-detail">
                  {copy.detail}: {probe.detail}
                </p>
                {probe.rawPreview ? (
                  <details className="probe-preview">
                    <summary>{copy.rawPreview}</summary>
                    <pre>{probe.rawPreview}</pre>
                  </details>
                ) : null}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

