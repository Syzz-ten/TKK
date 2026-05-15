import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { NextRequest } from 'next/server'

import { GET } from '@/app/api/ai-probe/route'
import { resetDbForTests } from '@/lib/db'

let previousCwd: string | null = null
let tempCwd: string | null = null
let originalFetch: typeof fetch
const previousEnv = new Map<string, string | undefined>()

function setEnv(key: string, value: string) {
  if (!previousEnv.has(key)) {
    previousEnv.set(key, process.env[key])
  }
  process.env[key] = value
}

function restoreEnv() {
  for (const [key, value] of previousEnv) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
  previousEnv.clear()
}

function configureProviders() {
  setEnv('TKCCLTO_LOCAL_AI_ENDPOINT', 'http://localhost:9999/v1')
  setEnv('TKCCLTO_LOCAL_AI_MODEL', 'local-model')
  setEnv('TKCCLTO_CLOUD_AI_ENDPOINT', 'https://example.com/v1')
  setEnv('TKCCLTO_CLOUD_AI_MODEL', 'cloud-model')
}

beforeEach(() => {
  previousCwd = process.cwd()
  tempCwd = mkdtempSync(join(tmpdir(), 'tkcclto-ai-probe-route-'))
  process.chdir(tempCwd)
  resetDbForTests()
  configureProviders()
  originalFetch = global.fetch
})

afterEach(() => {
  global.fetch = originalFetch
  restoreEnv()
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

function makeRequest(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

function mockProbeFetch() {
  const bodies: Array<Record<string, unknown>> = []
  global.fetch = mock.fn(async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    bodies.push(body)
    const hasImage = JSON.stringify(body).includes('image_url')

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: hasImage
                ? '{"reachable":true,"visionAccepted":true,"note":"vision ok"}'
                : '{"reachable":true}',
            },
          },
        ],
      }),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    )
  }) as typeof fetch

  return bodies
}

describe('/api/ai-probe', () => {
  it('keeps the aggregate response shape when no query is provided', async () => {
    mockProbeFetch()

    const response = await GET(makeRequest('/api/ai-probe'))
    const json = await response.json()

    assert.equal(response.status, 200)
    assert.equal(typeof json.generatedAt, 'string')
    assert.equal(json.local.providerMode, 'local')
    assert.equal(json.cloud.providerMode, 'cloud')
    assert.equal(Object.prototype.hasOwnProperty.call(json, 'provider'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(json, 'kind'), false)
  })

  it('returns a single local connectivity result', async () => {
    const bodies = mockProbeFetch()

    const response = await GET(makeRequest('/api/ai-probe?provider=local&kind=connectivity'))
    const json = await response.json()

    assert.equal(response.status, 200)
    assert.equal(json.provider, 'local')
    assert.equal(json.kind, 'connectivity')
    assert.equal(json.result.providerMode, 'local')
    assert.equal(json.result.visionSupported, null)
    assert.doesNotMatch(JSON.stringify(bodies[0]), /image_url/)
  })

  it('returns a single cloud vision result', async () => {
    const bodies = mockProbeFetch()

    const response = await GET(makeRequest('/api/ai-probe?provider=cloud&kind=vision'))
    const json = await response.json()

    assert.equal(response.status, 200)
    assert.equal(json.provider, 'cloud')
    assert.equal(json.kind, 'vision')
    assert.equal(json.result.providerMode, 'cloud')
    assert.equal(json.result.visionSupported, true)
    assert.match(JSON.stringify(bodies[0]), /image_url/)
  })

  it('rejects invalid provider or kind values', async () => {
    const providerResponse = await GET(makeRequest('/api/ai-probe?provider=bogus&kind=vision'))
    const kindResponse = await GET(makeRequest('/api/ai-probe?provider=local&kind=bogus'))

    assert.equal(providerResponse.status, 400)
    assert.equal(kindResponse.status, 400)
  })
})
