import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { RuntimeReadinessPanel } from '../src/components/runtime-readiness-panel'

const runtime = {
  ocr: {
    configuredPath: null,
    command: 'tesseract',
    available: true,
    language: 'eng',
    detail: 'OCR ready.',
  },
  ai: {
    local: {
      mode: 'local' as const,
      configured: true,
      verificationState: 'configured_unverified' as const,
      statusPillValue: 'manual' as const,
      endpoint: 'http://localhost:9999/v1',
      model: 'local-model',
      hasApiKey: true,
      label: 'Local AI',
      detail: 'Local AI configured.',
    },
    cloud: {
      mode: 'cloud' as const,
      configured: true,
      verificationState: 'configured_unverified' as const,
      statusPillValue: 'manual' as const,
      endpoint: 'https://example.com/v1',
      model: 'cloud-model',
      hasApiKey: true,
      label: 'Cloud AI',
      detail: 'Cloud AI configured.',
    },
  },
}

const settingsView = {
  ocrCommand: null,
  ocrLanguage: 'eng',
  localAi: {
    label: 'Local AI',
    endpoint: 'http://localhost:9999/v1',
    model: 'local-model',
    hasSecret: true,
  },
  cloudAi: {
    label: 'Cloud AI',
    endpoint: 'https://example.com/v1',
    model: 'cloud-model',
    hasSecret: true,
  },
}

function renderPanel() {
  return renderToStaticMarkup(
    createElement(RuntimeReadinessPanel, {
      locale: 'zh-CN',
      runtime,
      settingsView,
      settingsAction: () => undefined,
      configuredStatusLabel: '已配置',
      missingStatusLabel: '未配置',
      keepExistingKeyHint: '留空将保留现有密钥。',
      clearExistingKeyLabel: '清空当前密钥',
      savePendingLabel: '保存中...',
      copy: {
        title: '运行环境状态',
        description: '运行环境描述',
        ocrTitle: '本地 OCR',
        ocrDescription: 'OCR 描述',
        localAiTitle: '本地 AI 服务',
        localAiDescription: '本地 AI 描述',
        cloudAiTitle: '云端 AI 服务',
        cloudAiDescription: '云端 AI 描述',
        commandLabel: '命令',
        languageLabel: '语言',
        endpointLabel: '接口地址',
        modelLabel: '模型',
        apiKeyLabel: '密钥',
        ready: '已就绪',
        missing: '未配置',
      },
    }),
  )
}

describe('RuntimeReadinessPanel', () => {
  it('renders separate OCR, local AI, and cloud AI controls', () => {
    const html = renderPanel()

    assert.match(html, /data-testid="runtime-readiness-panel"/)
    assert.match(html, /刷新 OCR 状态/)
    assert.match(html, /测试本地 AI/)
    assert.match(html, /刷新本地连通/)
    assert.match(html, /测试云端 AI/)
    assert.match(html, /刷新云端连通/)
  })

  it('keeps API key inputs write-only and exposes only configured status', () => {
    const html = renderPanel()

    assert.match(html, /id="localAiSecret"[^>]*type="password"/)
    assert.match(html, /id="cloudAiSecret"[^>]*type="password"/)
    assert.match(html, /placeholder="留空保持现有密钥"/)
    assert.match(html, /密钥: •••••••• 已配置/)
    assert.match(html, /密钥状态：已配置/)
    assert.doesNotMatch(html, /local-secret|cloud-secret/)
    assert.doesNotMatch(html, /localAiApiKey|cloudAiApiKey/)
  })

  it('keeps runtime configuration collapsed by default', () => {
    const html = renderPanel()

    assert.match(html, /<details class="runtime-settings-details"><summary>展开运行配置<\/summary>/)
    assert.doesNotMatch(html, /<details class="runtime-settings-details" open/)
  })

  it('marks provider buttons with separate provider and kind hooks', () => {
    const html = renderPanel()

    assert.match(html, /data-testid="runtime-local-vision-button"/)
    assert.match(html, /data-testid="runtime-local-connectivity-button"/)
    assert.match(html, /data-testid="runtime-cloud-vision-button"/)
    assert.match(html, /data-testid="runtime-cloud-connectivity-button"/)
  })

  it('keeps probe buttons next to their matching result modules', () => {
    const html = renderPanel()

    assert.match(html, /data-testid="runtime-local-connectivity-module"/)
    assert.match(html, /data-testid="runtime-local-vision-module"/)
    assert.match(html, /data-testid="runtime-cloud-connectivity-module"/)
    assert.match(html, /data-testid="runtime-cloud-vision-module"/)
    assert.match(html, /连通检测/)
    assert.match(html, /视觉测试/)
  })

  it('renders OCR refresh as a local status action instead of a page submit', () => {
    const html = renderPanel()

    assert.match(html, /type="button"[^>]*data-testid="runtime-ocr-refresh-button"/)
    assert.match(html, /尚未刷新本轮状态/)
  })

  it('uses compact configured provider status copy', () => {
    const html = renderPanel()

    assert.match(html, /已配置，待检测/)
    assert.doesNotMatch(html, /当前未验证可用/)
    assert.doesNotMatch(html, /请运行 AI 连通性探测/)
  })
})
