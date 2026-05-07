import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resetDbForTests } from '@/lib/db'
import { getProviderReadiness } from '@/lib/runtime-readiness'

let previousCwd: string | null = null
let tempCwd: string | null = null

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

    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_API_KEY = previousKey
    process.env.TKCCLTO_LOCAL_AI_LABEL = previousLabel
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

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

    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_CLOUD_AI_API_KEY = previousKey
    process.env.TKCCLTO_CLOUD_AI_LABEL = previousLabel
    process.env.TKCCLTO_CLOUD_AI_MODEL = previousModel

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

