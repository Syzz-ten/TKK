import { getDb } from '@/lib/db'
import { loadLocalEnvIfPresent } from '@/lib/env'

export type RuntimeSettingKey =
  | 'ocr_command'
  | 'ocr_language'
  | 'local_ai_label'
  | 'local_ai_endpoint'
  | 'local_ai_model'
  | 'local_ai_api_key'
  | 'cloud_ai_label'
  | 'cloud_ai_endpoint'
  | 'cloud_ai_model'
  | 'cloud_ai_api_key'

export interface RuntimeSettingsSnapshot {
  ocrCommand: string | null
  ocrLanguage: string
  localAiLabel: string | null
  localAiEndpoint: string | null
  localAiModel: string | null
  localAiApiKey: string | null
  cloudAiLabel: string | null
  cloudAiEndpoint: string | null
  cloudAiModel: string | null
  cloudAiApiKey: string | null
}

export interface RuntimeSettingsPageSnapshot {
  ocrCommand: string | null
  ocrLanguage: string
  localAiLabel: string | null
  localAiEndpoint: string | null
  localAiModel: string | null
  hasLocalAiApiKey: boolean
  cloudAiLabel: string | null
  cloudAiEndpoint: string | null
  cloudAiModel: string | null
  hasCloudAiApiKey: boolean
}

function normalizeSettingValue(value: string | null | undefined) {
  const normalized = value?.trim() ?? ''
  return normalized || null
}

function getStoredSetting(key: RuntimeSettingKey) {
  const db = getDb()
  const row = db
    .prepare('SELECT value FROM runtime_settings WHERE key = ? LIMIT 1')
    .get(key) as { value: string | null } | undefined

  return normalizeSettingValue(row?.value ?? null)
}

function readSetting(key: RuntimeSettingKey, envKey: string) {
  loadLocalEnvIfPresent()
  return getStoredSetting(key) ?? normalizeSettingValue(process.env[envKey] ?? null)
}

export function getRuntimeSettingsSnapshot(): RuntimeSettingsSnapshot {
  return {
    ocrCommand: readSetting('ocr_command', 'TKCCLTO_TESSERACT_PATH'),
    ocrLanguage: readSetting('ocr_language', 'TKCCLTO_OCR_LANG') ?? 'eng',
    localAiLabel: readSetting('local_ai_label', 'TKCCLTO_LOCAL_AI_LABEL'),
    localAiEndpoint: readSetting('local_ai_endpoint', 'TKCCLTO_LOCAL_AI_ENDPOINT'),
    localAiModel: readSetting('local_ai_model', 'TKCCLTO_LOCAL_AI_MODEL'),
    localAiApiKey: readSetting('local_ai_api_key', 'TKCCLTO_LOCAL_AI_API_KEY'),
    cloudAiLabel: readSetting('cloud_ai_label', 'TKCCLTO_CLOUD_AI_LABEL'),
    cloudAiEndpoint: readSetting('cloud_ai_endpoint', 'TKCCLTO_CLOUD_AI_ENDPOINT'),
    cloudAiModel: readSetting('cloud_ai_model', 'TKCCLTO_CLOUD_AI_MODEL'),
    cloudAiApiKey: readSetting('cloud_ai_api_key', 'TKCCLTO_CLOUD_AI_API_KEY'),
  }
}

export function getRuntimeSettingsPageSnapshot(): RuntimeSettingsPageSnapshot {
  const snapshot = getRuntimeSettingsSnapshot()

  return {
    ocrCommand: snapshot.ocrCommand,
    ocrLanguage: snapshot.ocrLanguage,
    localAiLabel: snapshot.localAiLabel,
    localAiEndpoint: snapshot.localAiEndpoint,
    localAiModel: snapshot.localAiModel,
    hasLocalAiApiKey: Boolean(snapshot.localAiApiKey),
    cloudAiLabel: snapshot.cloudAiLabel,
    cloudAiEndpoint: snapshot.cloudAiEndpoint,
    cloudAiModel: snapshot.cloudAiModel,
    hasCloudAiApiKey: Boolean(snapshot.cloudAiApiKey),
  }
}

export function resolveSecretSettingUpdate(submittedValue: string | null | undefined, clearRequested: boolean) {
  const normalized = submittedValue?.trim() ?? ''

  if (clearRequested) {
    return {
      shouldUpdate: true,
      value: null as string | null,
    }
  }

  if (normalized) {
    return {
      shouldUpdate: true,
      value: normalized,
    }
  }

  return {
    shouldUpdate: false,
    value: null as string | null,
  }
}

export function updateRuntimeSettings(input: Partial<Record<RuntimeSettingKey, string | null | undefined>>) {
  const db = getDb()
  const now = new Date().toISOString()
  const entries = Object.entries(input) as Array<[RuntimeSettingKey, string | null | undefined]>
  const upsert = db.prepare(`
    INSERT INTO runtime_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `)

  for (const [key, value] of entries) {
    upsert.run(key, normalizeSettingValue(value), now)
  }
}
