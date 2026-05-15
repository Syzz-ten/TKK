import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  buildAiAnalysisPayload,
  probeAiProvider,
  probeAiProviderConnectivity,
  runAiAnalysis,
} from '@/lib/ai/provider'
import { resetDbForTests } from '@/lib/db'
import { updateRuntimeSettings } from '@/lib/runtime-settings'

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAWSURBVBhXY/j///9/BgYGEGYAsf8DAFa7Cfdf9HzVAAAAAElFTkSuQmCC'

const tempDirs: string[] = []
let previousCwd: string | null = null
let tempCwd: string | null = null

beforeEach(() => {
  previousCwd = process.cwd()
  tempCwd = mkdtempSync(join(tmpdir(), 'tkcclto-ai-provider-cwd-'))
  process.chdir(tempCwd)
  resetDbForTests()
})

afterEach(async () => {
  resetDbForTests()
  if (previousCwd) {
    process.chdir(previousCwd)
  }
  if (tempCwd) {
    await rm(tempCwd, { recursive: true, force: true })
  }
  previousCwd = null
  tempCwd = null
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function createTinyImageFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'tkcclto-ai-'))
  tempDirs.push(dir)
  const imagePath = join(dir, 'frame.png')
  await writeFile(imagePath, Buffer.from(TINY_PNG_BASE64, 'base64'))
  return imagePath
}

describe('buildAiAnalysisPayload', () => {
  it('keeps video metadata and frame text together for provider calls', async () => {
    const payload = await buildAiAnalysisPayload({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnancy update',
        durationSeconds: 12,
        publishTimestamp: '2026-04-02T00:00:00.000Z',
      },
      frames: [
        {
          captureScope: 'video_frame',
          frameIndex: 0,
          requestedSecond: 1,
          imagePath: null,
          captureStatus: 'failed',
          overlayText: 'How I was feeling at 6 weeks pregnant',
          captureMethod: null,
          captureFailureReason: null,
        },
      ],
    })

    assert.equal(payload.video.platformVideoId, '123')
    assert.equal(payload.frames[0]?.overlayText, 'How I was feeling at 6 weeks pregnant')
    assert.equal(payload.frames[0]?.imageBase64, null)
    assert.equal(payload.providerRequest.selectedFrames.length, 1)
  })

  it('includes custom analysis profile guidance while preserving the core JSON keys', async () => {
    const payload = await buildAiAnalysisPayload({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnancy update',
        durationSeconds: 12,
        publishTimestamp: '2026-04-02T00:00:00.000Z',
      },
      analysisProfile: {
        id: 'profile-1',
        name: 'OCR-first',
        description: 'Favor OCR evidence.',
        promptInstructions: 'Use OCR before visual guessing.',
        jsonSchemaHint: '{"custom":"guidance-only"}',
        acceptanceNotes: 'Treat keywords as intent only.',
        isDefault: false,
      },
      frames: [],
    })

    assert.match(payload.providerRequest.prompt, /Use OCR before visual guessing\./)
    assert.match(payload.providerRequest.prompt, /Treat keywords as intent only\./)
    assert.match(payload.providerRequest.prompt, /guidance-only/)
    assert.match(payload.providerRequest.prompt, /Use exactly these keys: isRealPerson, isRealisticStyle, sceneSummary, visibleActions, containsProduct, containsBaby, containsTextOverlay, isAiGenerated, matchedTerms, evidenceSources\./)
  })

  it('still emits the default core rule set when profile prompt fields are empty', async () => {
    const payload = await buildAiAnalysisPayload({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'update',
        durationSeconds: 12,
        publishTimestamp: '2026-04-02T00:00:00.000Z',
      },
      analysisProfile: {
        id: 'profile-empty',
        name: 'Empty profile',
        description: '',
        promptInstructions: '',
        jsonSchemaHint: '',
        acceptanceNotes: '',
        isDefault: false,
      },
      frames: [],
    })

    assert.match(payload.providerRequest.prompt, /Do not infer sensitive personal states from appearance only\./)
    assert.match(payload.providerRequest.prompt, /Treat the keyword context as operator intent, not as direct evidence\./)
    assert.match(payload.providerRequest.prompt, /Only output the final JSON object\./)
  })

  it('threads keyword context into the analysis prompt as relevance guidance only', async () => {
    const payload = await buildAiAnalysisPayload({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'update',
        durationSeconds: 12,
        publishTimestamp: '2026-04-02T00:00:00.000Z',
      },
      keywordContext: 'pregnancy week 6',
      frames: [],
    })

    assert.match(payload.providerRequest.prompt, /Keyword context for relevance only: pregnancy week 6/i)
    assert.match(payload.providerRequest.prompt, /not as direct evidence/i)
  })
})

describe('runAiAnalysis', () => {
  it('fails gracefully when no endpoint is configured', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = ''
    process.env.TKCCLTO_LOCAL_AI_MODEL = ''

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: null,
        durationSeconds: null,
        publishTimestamp: null,
      },
      frames: [],
    })

    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.analysisStatus, 'failed')
    assert.match(result.failureReason ?? '', /no endpoint configured/i)
  })

  it('uses the local chat completions path when no frame image is available', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'demo-model'

    const originalFetch = global.fetch
    global.fetch = mock.fn(async (input: string | URL | Request, init?: RequestInit) => {
      assert.equal(String(input), 'http://localhost:9999/v1/chat/completions')
      const requestBody = JSON.parse(String(init?.body ?? '{}'))
      assert.deepEqual(requestBody.response_format, { type: 'json_object' })
      assert.equal(requestBody.top_p, 0.1)
      assert.equal(requestBody.n, 1)
      assert.equal(requestBody.stream, false)

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"isRealPerson":true,"isAiGenerated":false,"sceneSummary":"single person speaking indoors","visibleActions":["talking to camera"],"matchedTerms":["pregnant"],"evidenceSources":["caption"]}',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnant update',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      frames: [],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.sceneSummary, 'single person speaking indoors')
    assert.deepEqual(result.matchedTerms, ['pregnant'])
    assert.deepEqual(result.evidenceSources, ['caption'])
    assert.equal(result.isAiGenerated, false)
  })

  it('uses the local chat completions path when a frame image is available', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'demo-model'

    const imagePath = await createTinyImageFixture()
    const originalFetch = global.fetch
    global.fetch = mock.fn(async (input: string | URL | Request, init?: RequestInit) => {
      assert.equal(String(input), 'http://localhost:9999/v1/chat/completions')
      const requestBody = JSON.parse(String(init?.body ?? '{}'))
      assert.deepEqual(requestBody.response_format, { type: 'json_object' })
      assert.equal(requestBody.top_p, 0.1)
      assert.equal(requestBody.n, 1)
      assert.equal(requestBody.stream, false)

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '```json\n{"isRealPerson":true,"isRealisticStyle":true,"sceneSummary":"ice cream close-up","visibleActions":["scooping"],"containsProduct":true,"containsBaby":false,"containsTextOverlay":true,"isAiGenerated":true,"matchedTerms":["fight"],"evidenceSources":["overlay_text","visual_only"]}\n```',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnant update',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      frames: [
        {
          captureScope: 'video_frame',
          frameIndex: 0,
          requestedSecond: 1,
          imagePath,
          captureStatus: 'success',
          overlayText: 'fight over men',
          captureMethod: 'locator-screenshot:video[0]',
          captureFailureReason: null,
        },
      ],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.sceneSummary, 'ice cream close-up')
    assert.equal(result.containsProduct, true)
    assert.deepEqual(result.evidenceSources, ['overlay_text', 'visual_only'])
  })

  it('recovers structured JSON when the local model mixes reasoning text around the payload', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'demo-model'

    const originalFetch = global.fetch
    global.fetch = mock.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                reasoning_content:
                  'I will think briefly before answering. {"isRealPerson":true,"isRealisticStyle":true,"sceneSummary":"single person indoors","visibleActions":["talking to camera"],"containsProduct":false,"containsBaby":false,"containsTextOverlay":true,"isAiGenerated":false,"matchedTerms":["pregnant"],"evidenceSources":["caption"]}',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnant update',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      frames: [],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.sceneSummary, 'single person indoors')
    assert.equal(result.isAiGenerated, false)
    assert.deepEqual(result.matchedTerms, ['pregnant'])
  })

  it('recovers fenced JSON even when the response contains extra narration', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'demo-model'

    const originalFetch = global.fetch
    global.fetch = mock.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  'Here is the final answer.`json\n{"isRealPerson":true,"isRealisticStyle":true,"sceneSummary":"close-up selfie","visibleActions":["speaking"],"containsProduct":false,"containsBaby":false,"containsTextOverlay":true,"isAiGenerated":false,"matchedTerms":["pregnancy"],"evidenceSources":["overlay_text"]}\n`Done.',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnancy update',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      frames: [],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.sceneSummary, 'close-up selfie')
    assert.deepEqual(result.evidenceSources, ['overlay_text'])
  })

  it('retries without response_format when the provider rejects JSON mode', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'demo-model'

    const originalFetch = global.fetch
    let callCount = 0
    global.fetch = mock.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      callCount += 1
      const requestBody = JSON.parse(String(init?.body ?? '{}'))

      if (callCount === 1) {
        assert.deepEqual(requestBody.response_format, { type: 'json_object' })
        assert.equal(requestBody.top_p, 0.1)
        return new Response('response_format is not supported', { status: 400 })
      }

      assert.equal(requestBody.response_format, undefined)
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"isRealPerson":true,"isRealisticStyle":true,"sceneSummary":"single person indoors","visibleActions":["talking to camera"],"containsProduct":false,"containsBaby":false,"containsTextOverlay":true,"isAiGenerated":false,"matchedTerms":["pregnant"],"evidenceSources":["caption"]}',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnant update',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      frames: [],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(callCount, 2)
    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.sceneSummary, 'single person indoors')
  })

  it('normalizes common localized boolean strings from the provider payload', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'demo-model'

    const originalFetch = global.fetch
    global.fetch = mock.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"isRealPerson":"是","isRealisticStyle":"true","containsProduct":"否","containsBaby":"不确定","containsTextOverlay":"yes","isAiGenerated":"no","sceneSummary":"single person indoors","visibleActions":["talking to camera"],"matchedTerms":["pregnant"],"evidenceSources":["caption"]}',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnant update',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      frames: [],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.isRealPerson, true)
    assert.equal(result.containsProduct, false)
    assert.equal(result.containsBaby, null)
    assert.equal(result.containsTextOverlay, true)
    assert.equal(result.isAiGenerated, false)
  })

  it('keeps core keys even when the repair pass sees a custom schema hint', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'demo-model'

    const originalFetch = global.fetch
    let callCount = 0
    global.fetch = mock.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      callCount += 1
      const requestBody = JSON.parse(String(init?.body ?? '{}'))

      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: 'Free-form response without valid JSON.',
                },
              },
            ],
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        )
      }

      assert.match(
        JSON.stringify(requestBody.messages),
        /Keep exactly these keys: isRealPerson, isRealisticStyle, sceneSummary, visibleActions, containsProduct, containsBaby, containsTextOverlay, isAiGenerated, matchedTerms, evidenceSources\./,
      )

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"isRealPerson":true,"isRealisticStyle":true,"sceneSummary":"single person indoors","visibleActions":["talking to camera"],"containsProduct":false,"containsBaby":false,"containsTextOverlay":true,"isAiGenerated":false,"matchedTerms":["pregnant"],"evidenceSources":["caption"]}',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnant update',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      analysisProfile: {
        id: 'profile-repair',
        name: 'Loose schema',
        description: '',
        promptInstructions: 'Return a short result.',
        jsonSchemaHint: '{"short":"ok"}',
        acceptanceNotes: '',
        isDefault: false,
      },
      frames: [],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.isAiGenerated, false)
  })
})


  it('repairs a noisy local response with a second structured pass', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'demo-model'

    const originalFetch = global.fetch
    let callCount = 0
    global.fetch = mock.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      callCount += 1
      const requestBody = JSON.parse(String(init?.body ?? '{}'))

      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: 'This looks like a real person speaking indoors with pregnancy-related overlay text.',
                },
              },
            ],
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        )
      }

      assert.equal(requestBody.top_p, 0.1)
      assert.equal(requestBody.n, 1)
      assert.equal(requestBody.stream, false)
      assert.match(JSON.stringify(requestBody.messages), /Convert the following model output into exactly one valid JSON object/i)

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"isRealPerson":true,"isRealisticStyle":true,"sceneSummary":"single person indoors","visibleActions":["talking to camera"],"containsProduct":false,"containsBaby":false,"containsTextOverlay":true,"isAiGenerated":false,"matchedTerms":["pregnant"],"evidenceSources":["caption"]}',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'pregnant update',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      frames: [],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(callCount, 2)
    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.sceneSummary, 'single person indoors')
    assert.equal(result.isAiGenerated, false)
  })
describe('probeAiProvider', () => {
  it('fails gracefully when no provider config is available', async () => {
    const previousEndpoint = process.env.TKCCLTO_CLOUD_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_CLOUD_AI_MODEL
    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = ''
    process.env.TKCCLTO_CLOUD_AI_MODEL = ''

    const result = await probeAiProvider('cloud')

    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_CLOUD_AI_MODEL = previousModel

    assert.equal(result.success, false)
    assert.match(result.detail, /no endpoint configured|no model configured|尚未配置.*(接口地址|模型)/i)
  })

  it('uses the local chat completions path for visual probing', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'vision-model'

    const originalFetch = global.fetch
    global.fetch = mock.fn(async (input: string | URL | Request, init?: RequestInit) => {
      assert.equal(String(input), 'http://localhost:9999/v1/chat/completions')
      const requestBody = JSON.parse(String(init?.body ?? '{}'))
      assert.deepEqual(requestBody.response_format, { type: 'json_object' })
      assert.equal(requestBody.top_p, 0.1)
      assert.equal(requestBody.n, 1)
      assert.equal(requestBody.stream, false)

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '{"reachable":true,"visionAccepted":true,"note":"ok"}',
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

    const result = await probeAiProvider('local')

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.success, true)
    assert.equal(result.visionSupported, true)
    assert.equal(result.resolvedEndpoint, 'http://localhost:9999/v1/chat/completions')
  })

  it('uses the cloud chat completions path for multimodal probing', async () => {
    const previousEndpoint = process.env.TKCCLTO_CLOUD_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_CLOUD_AI_MODEL
    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = 'https://example.com/v1'
    process.env.TKCCLTO_CLOUD_AI_MODEL = 'vision-model'

    const originalFetch = global.fetch
    global.fetch = mock.fn(async (input: string | URL | Request) => {
      assert.equal(String(input), 'https://example.com/v1/chat/completions')

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '{"reachable":true,"visionAccepted":true,"note":"ok"}',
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

    const result = await probeAiProvider('cloud')

    global.fetch = originalFetch
    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_CLOUD_AI_MODEL = previousModel

    assert.equal(result.success, true)
    assert.equal(result.visionSupported, true)
    assert.equal(result.resolvedEndpoint, 'https://example.com/v1/chat/completions')
  })
})

describe('probeAiProviderConnectivity', () => {
  it('uses a lightweight text-only request for local connectivity', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = 'http://localhost:9999/v1'
    process.env.TKCCLTO_LOCAL_AI_MODEL = 'text-model'

    const originalFetch = global.fetch
    global.fetch = mock.fn(async (input: string | URL | Request, init?: RequestInit) => {
      assert.equal(String(input), 'http://localhost:9999/v1/chat/completions')
      const requestBody = JSON.parse(String(init?.body ?? '{}'))
      assert.equal(requestBody.max_tokens, 24)
      assert.deepEqual(requestBody.response_format, { type: 'json_object' })
      assert.doesNotMatch(JSON.stringify(requestBody), /image_url/)

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '{"reachable":true}',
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

    const result = await probeAiProviderConnectivity('local')

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.success, true)
    assert.equal(result.providerMode, 'local')
    assert.equal(result.visionSupported, null)
    assert.equal(result.resolvedEndpoint, 'http://localhost:9999/v1/chat/completions')
  })

  it('reports non-2xx connectivity responses without running a vision probe', async () => {
    const previousEndpoint = process.env.TKCCLTO_CLOUD_AI_ENDPOINT
    const previousModel = process.env.TKCCLTO_CLOUD_AI_MODEL
    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = 'https://example.com/v1'
    process.env.TKCCLTO_CLOUD_AI_MODEL = 'text-model'

    const originalFetch = global.fetch
    global.fetch = mock.fn(async () => {
      return new Response('bad key', { status: 401 })
    }) as typeof fetch

    const result = await probeAiProviderConnectivity('cloud')

    global.fetch = originalFetch
    process.env.TKCCLTO_CLOUD_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_CLOUD_AI_MODEL = previousModel

    assert.equal(result.success, false)
    assert.equal(result.visionSupported, null)
    assert.match(result.detail, /HTTP 401|连通性请求返回/)
    assert.equal(result.rawPreview, 'bad key')
  })
})

describe('server-side runtime settings api keys', () => {
  it('still reads a persisted api key from server-side runtime settings', async () => {
    const previousEndpoint = process.env.TKCCLTO_LOCAL_AI_ENDPOINT
    const previousKey = process.env.TKCCLTO_LOCAL_AI_API_KEY
    const previousModel = process.env.TKCCLTO_LOCAL_AI_MODEL
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = ''
    process.env.TKCCLTO_LOCAL_AI_API_KEY = ''
    process.env.TKCCLTO_LOCAL_AI_MODEL = ''

    updateRuntimeSettings({
      local_ai_endpoint: 'http://localhost:9999/v1',
      local_ai_model: 'text-model',
      local_ai_api_key: 'persisted-local-key',
    })

    const originalFetch = global.fetch
    global.fetch = mock.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string> | undefined
      assert.equal(headers?.authorization, 'Bearer persisted-local-key')

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"isRealPerson":true,"isRealisticStyle":true,"sceneSummary":"single person indoors","visibleActions":["talking to camera"],"containsProduct":false,"containsBaby":false,"containsTextOverlay":false,"isAiGenerated":false,"matchedTerms":[],"evidenceSources":["caption"]}',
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

    const result = await runAiAnalysis({
      mode: 'local',
      video: {
        platformVideoId: '123',
        url: 'https://www.tiktok.com/@demo/video/123',
        authorHandle: 'demo',
        caption: 'persisted key check',
        durationSeconds: 12,
        publishTimestamp: null,
      },
      frames: [],
    })

    global.fetch = originalFetch
    process.env.TKCCLTO_LOCAL_AI_ENDPOINT = previousEndpoint
    process.env.TKCCLTO_LOCAL_AI_API_KEY = previousKey
    process.env.TKCCLTO_LOCAL_AI_MODEL = previousModel

    assert.equal(result.analysisStatus, 'completed')
    assert.equal(result.sceneSummary, 'single person indoors')
  })
})
