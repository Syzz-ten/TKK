import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { getRuntimeSettingsSnapshot } from '@/lib/runtime-settings'

export interface ProviderReadiness {
  mode: 'local' | 'cloud'
  configured: boolean
  verificationState: 'missing' | 'configured_unverified'
  statusPillValue: 'inactive' | 'manual'
  endpoint: string | null
  model: string | null
  hasApiKey: boolean
  label: string | null
  detail: string
}

export interface OcrReadiness {
  configuredPath: string | null
  command: string
  available: boolean
  language: string
  detail: string
}

export interface RuntimeReadiness {
  ocr: OcrReadiness
  ai: {
    local: ProviderReadiness
    cloud: ProviderReadiness
  }
}

function inferProviderLabel(endpoint: string | null, label: string | null) {
  if (label) {
    return label
  }

  if (!endpoint) {
    return null
  }

  try {
    return new URL(endpoint).host
  } catch {
    return endpoint
  }
}

export function getProviderReadiness(mode: 'local' | 'cloud'): ProviderReadiness {
  const settings = getRuntimeSettingsSnapshot()
  const endpoint = mode === 'local' ? settings.localAiEndpoint : settings.cloudAiEndpoint
  const apiKey = mode === 'local' ? settings.localAiApiKey : settings.cloudAiApiKey
  const label = mode === 'local' ? settings.localAiLabel : settings.cloudAiLabel
  const model = mode === 'local' ? settings.localAiModel : settings.cloudAiModel

  if (!endpoint || !model) {
    return {
      mode,
      configured: false,
      verificationState: 'missing',
      statusPillValue: 'inactive',
      endpoint,
      model,
      hasApiKey: Boolean(apiKey),
      label: inferProviderLabel(endpoint, label),
      detail: !endpoint
        ? mode === 'local'
          ? '尚未配置本地 AI 地址。'
          : '尚未配置云端 AI 地址。'
        : mode === 'local'
          ? '尚未配置本地 AI 模型。'
          : '尚未配置云端 AI 模型。',
    }
  }

  return {
    mode,
    configured: true,
    verificationState: 'configured_unverified',
    statusPillValue: 'manual',
    endpoint,
    model,
    hasApiKey: Boolean(apiKey),
    label: inferProviderLabel(endpoint, label),
    detail:
      mode === 'local'
        ? `已配置 ${inferProviderLabel(endpoint, label) ?? endpoint}，当前模型为 ${model}，但当前未验证可用。请运行 AI 连通性探测确认本地服务是否真的可达。`
        : `已配置 ${inferProviderLabel(endpoint, label) ?? endpoint}，当前模型为 ${model}，但当前未验证可用。请运行 AI 连通性探测确认云端接口是否真的可达。`,
  }
}

export function getOcrReadiness(): OcrReadiness {
  const settings = getRuntimeSettingsSnapshot()
  const configuredPath = settings.ocrCommand
  const command = configuredPath || 'tesseract'
  const language = settings.ocrLanguage || 'eng'

  if (configuredPath && !existsSync(configuredPath)) {
    return {
      configuredPath,
      command,
      available: false,
      language,
      detail: `当前配置的 OCR 路径不存在：${configuredPath}`,
    }
  }

  const probe = spawnSync(command, ['--version'], {
    windowsHide: true,
    encoding: 'utf8',
  })

  if (probe.status === 0) {
    return {
      configuredPath,
      command,
      available: true,
      language,
      detail: configuredPath
        ? `OCR 命令可用：${configuredPath}`
        : 'OCR 命令已存在于系统 PATH 中。',
    }
  }

  return {
    configuredPath,
    command,
    available: false,
    language,
    detail: configuredPath
      ? `无法执行当前 OCR 命令：${configuredPath}`
      : '系统 PATH 中未找到可用的 OCR 命令。',
  }
}

export function getRuntimeReadiness(): RuntimeReadiness {
  return {
    ocr: getOcrReadiness(),
    ai: {
      local: getProviderReadiness('local'),
      cloud: getProviderReadiness('cloud'),
    },
  }
}

