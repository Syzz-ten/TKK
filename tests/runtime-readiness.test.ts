import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resetDbForTests } from '@/lib/db'
import { getProviderReadiness } from '@/lib/runtime-readiness'
import {
  getRuntimeSettingsPageSnapshot,
  getRuntimeSettingsSnapshot,
  resolveSecretSettingUpdate,
  updateRuntimeSettings,
} from '@/lib/runtime-settings'

let previousCwd: string | null = null
let tempCwd: string | null = null

function restoreEnvValue(key: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[key]
    return
  }

  process.env[key] = value
}

beforeEach(() => {
  previousCwd = process.cwd()
  tempCwd = mkdtempSync(join(tmpdir(), 'tkcclto-readiness-test-'))
  process.chdir(tempCwd)
  resetDbForTests()
})

afterEach(() => {
  resetDbForTests()
  if (previousCwd) {
    process.chdir(previousCwd)
  }
  if (tempCwd) {
    rmSync(tempCwd, { recursive: true, force: true })
  }
  previousCwd = null
  tempCwd = null
})

describe('getProviderReadiness', () => {
  it('reports an unconfigured local provider clearly', () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousKey = process.env.TKCCLTO_LOCAL_AI_API_KEY
    const previousLabel = process.env.TKCCLTO_LOCAL_AI_LABEL
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL

    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = ''
    process.env.TKCCLTO_LOCAL_AI_API_KEY = ''
    process.env.TKCCLTO_LOCAL_AI_LABEL = ''
    process.env.TKCCLTO_LOCAL_AI_MODEL = ''

    const readiness = getProviderReadiness('local')

    restoreEnvValue('TKCCLTO_LOCAL_AI_ENDPOINT', previousEndpoint)
    restoreEnvValue('TKCCLTO_LOCAL_AI_API_KEY', previousKey)
    restoreEnvValue('TKCCLTO_LOCAL_AI_LABEL', previousLabel)
    restoreEnvValue('TKCCLTO_LOCAL_AI_MODEL', previousModel)

    assert.equal(readiness.configured, false)
    assert.equal(readiness.verificationState, 'missing')
    assert.equal(readiness.statusPillValue, 'inactive')
    assert.match(readiness.detail, /no local ai endpoint configured|尚未配置本地 ai 地址/i)
  })

  it('reports a configured cloud provider as unverified instead of callable', () => {
    const previousEndpoint = process.env.TKCCLTO_CLOUD_AI_ENDPOINT
    const previousKey = process.env.TKCCLTO_CLOUD_AI_API_KEY
    const previousLabel = process.env.TKCCLTO_CLOUD_AI_LABEL
    const previousModel = process.env.TKCCLTO_CLOUD_AI_MODEL

    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = 'https://api.example.com'
    process.env.TKCCLTO_CLOUD_AI_API_KEY = 'secret'
    delete process.env.TKCCLTO_CLOUD_AI_LABEL
    process.env.TKCCLTO_CLOUD_AI_MODEL = 'demo-model'

    const readiness = getProviderReadiness('cloud')

    restoreEnvValue('TKCCLTO_CLOUD_AI_ENDPOINT', previousEndpoint)
    restoreEnvValue('TKCCLTO_CLOUD_AI_API_KEY', previousKey)
    restoreEnvValue('TKCCLTO_CLOUD_AI_LABEL', previousLabel)
    restoreEnvValue('TKCCLTO_CLOUD_AI_MODEL', previousModel)

    assert.equal(readiness.configured, true)
    assert.equal(readiness.verificationState, 'configured_unverified')
    assert.equal(readiness.statusPillValue, 'manual')
    assert.equal(readiness.label, 'api.example.com')
    assert.equal(readiness.hasApiKey, true)
    assert.equal(readiness.model, 'demo-model')
    assert.match(readiness.detail, /未验证可用|not yet verified/i)
    assert.doesNotMatch(readiness.detail, /已可调用|ready to call/i)
  })
})

describe('getRuntimeSettingsPageSnapshot', () => {
  it('omits api key values while preserving configured flags for the page', () => {
    const previousLocalEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousLocalKey = process.env.TKCCLTO_LOCAL_AI_API_KEY
    const previousLocalLabel = process.env.TKCCLTO_LOCAL_AI_LABEL
    const previousLocalModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    const previousCloudEndpoint = process.env.TKCCLTO_CLOUD_AI_ENDPOINT
    const previousCloudKey = process.env.TKCCLTO_CLOUD_AI_API_KEY
    const previousCloudLabel = process.env.TKCCLTO_CLOUD_AI_LABEL
    const previousCloudModel = process.env.TKCCLTO_CLOUD_AI_MODEL

    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = ''
    process.env.TKCCLTO_LOCAL_AI_API_KEY = ''
    process.env.TKCCLTO_LOCAL_AI_LABEL = ''
    process.env.TKCCLTO_LOCAL_AI_MODEL = ''
    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = ''
    process.env.TKCCLTO_CLOUD_AI_API_KEY = ''
    process.env.TKCCLTO_CLOUD_AI_LABEL = ''
    process.env.TKCCLTO_CLOUD_AI_MODEL = ''

    updateRuntimeSettings({
      local_ai_label: 'Local provider',
      local_ai_endpoint: 'http://localhost:9999/v1',
      local_ai_model: 'local-model',
      local_ai_api_key: 'local-secret',
      cloud_ai_label: 'Cloud provider',
      cloud_ai_endpoint: 'https://example.com/v1',
      cloud_ai_model: 'cloud-model',
      cloud_ai_api_key: 'cloud-secret',
    })

    const pageSnapshot = getRuntimeSettingsPageSnapshot()
    const readiness = getProviderReadiness('local')
    const serialized = JSON.stringify(pageSnapshot)

    restoreEnvValue('TKCCLTO_LOCAL_AI_ENDPOINT', previousLocalEndpoint)
    restoreEnvValue('TKCCLTO_LOCAL_AI_API_KEY', previousLocalKey)
    restoreEnvValue('TKCCLTO_LOCAL_AI_LABEL', previousLocalLabel)
    restoreEnvValue('TKCCLTO_LOCAL_AI_MODEL', previousLocalModel)
    restoreEnvValue('TKCCLTO_CLOUD_AI_ENDPOINT', previousCloudEndpoint)
    restoreEnvValue('TKCCLTO_CLOUD_AI_API_KEY', previousCloudKey)
    restoreEnvValue('TKCCLTO_CLOUD_AI_LABEL', previousCloudLabel)
    restoreEnvValue('TKCCLTO_CLOUD_AI_MODEL', previousCloudModel)

    assert.equal(pageSnapshot.localAiEndpoint, 'http://localhost:9999/v1')
    assert.equal(pageSnapshot.cloudAiEndpoint, 'https://example.com/v1')
    assert.equal(pageSnapshot.hasLocalAiApiKey, true)
    assert.equal(pageSnapshot.hasCloudAiApiKey, true)
    assert.equal(Object.prototype.hasOwnProperty.call(pageSnapshot, 'localAiApiKey'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(pageSnapshot, 'cloudAiApiKey'), false)
    assert.doesNotMatch(serialized, /local-secret/)
    assert.doesNotMatch(serialized, /cloud-secret/)
    assert.equal(readiness.hasApiKey, true)
  })
})

describe('resolveSecretSettingUpdate', () => {
  it('keeps the existing key when the submission is blank', () => {
    const previousLocalKey = process.env.TKCCLTO_LOCAL_AI_API_KEY
    delete process.env.TKCCLTO_LOCAL_AI_API_KEY

    updateRuntimeSettings({
      local_ai_api_key: 'existing-local-key',
    })

    const secretUpdate = resolveSecretSettingUpdate('', false)

    updateRuntimeSettings({
      local_ai_label: 'Updated local label',
      ...(secretUpdate.shouldUpdate ? { local_ai_api_key: secretUpdate.value } : {}),
    })

    assert.equal(secretUpdate.shouldUpdate, false)
    assert.equal(getRuntimeSettingsSnapshot().localAiApiKey, 'existing-local-key')

    restoreEnvValue('TKCCLTO_LOCAL_AI_API_KEY', previousLocalKey)
  })

  it('overrides the existing key when a new value is provided', () => {
    const previousLocalKey = process.env.TKCCLTO_LOCAL_AI_API_KEY
    delete process.env.TKCCLTO_LOCAL_AI_API_KEY

    updateRuntimeSettings({
      local_ai_api_key: 'existing-local-key',
    })

    const secretUpdate = resolveSecretSettingUpdate('new-local-key', false)

    updateRuntimeSettings({
      ...(secretUpdate.shouldUpdate ? { local_ai_api_key: secretUpdate.value } : {}),
    })

    assert.equal(secretUpdate.shouldUpdate, true)
    assert.equal(getRuntimeSettingsSnapshot().localAiApiKey, 'new-local-key')

    restoreEnvValue('TKCCLTO_LOCAL_AI_API_KEY', previousLocalKey)
  })

  it('clears the existing key only when explicitly requested', () => {
    const previousCloudKey = process.env.TKCCLTO_CLOUD_AI_API_KEY
    delete process.env.TKCCLTO_CLOUD_AI_API_KEY

    updateRuntimeSettings({
      cloud_ai_api_key: 'existing-cloud-key',
    })

    const secretUpdate = resolveSecretSettingUpdate('', true)

    updateRuntimeSettings({
      ...(secretUpdate.shouldUpdate ? { cloud_ai_api_key: secretUpdate.value } : {}),
    })

    assert.equal(secretUpdate.shouldUpdate, true)
    assert.equal(getRuntimeSettingsSnapshot().cloudAiApiKey, null)

    restoreEnvValue('TKCCLTO_CLOUD_AI_API_KEY', previousCloudKey)
  })
})

