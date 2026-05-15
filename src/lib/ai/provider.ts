import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { performance } from 'node:perf_hooks'

import { loadLocalEnvIfPresent } from '@/lib/env'
import { getRuntimeSettingsSnapshot } from '@/lib/runtime-settings'
import type { AiProviderMode, AnalysisProfileSnapshot } from '@/lib/types'
import type { CapturedFrameRecord } from '@/lib/tiktok/frame-capture'

export interface AnalyzeVideoInput {
  mode: Exclude<AiProviderMode, 'off'>
  analysisProfile?: AnalysisProfileSnapshot | null
  video: {
    platformVideoId: string
    url: string
    authorHandle: string | null
    caption: string | null
    durationSeconds: number | null
    publishTimestamp: string | null
  }
  keywordContext?: string | null
  frames: CapturedFrameRecord[]
}

export interface AiAnalysisExecutionResult {
  analysisStatus: 'completed' | 'failed'
  providerMode: Exclude<AiProviderMode, 'off'>
  providerLabel: string | null
  isRealPerson: boolean | null
  isRealisticStyle: boolean | null
  sceneSummary: string | null
  visibleActions: string[]
  containsProduct: boolean | null
  containsBaby: boolean | null
  containsTextOverlay: boolean | null
  isAiGenerated: boolean | null
  matchedTerms: string[]
  evidenceSources: string[]
  rawResultJson: string | null
  failureReason: string | null
}

export interface AiProviderProbeResult {
  success: boolean
  providerMode: Exclude<AiProviderMode, 'off'>
  providerLabel: string | null
  resolvedEndpoint: string | null
  model: string | null
  latencyMs: number | null
  visionSupported: boolean | null
  detail: string
  rawPreview: string | null
}

interface ProviderConfig {
  endpoint: string | null
  apiKey: string | null
  label: string | null
  model: string | null
}

interface EncodedFrame {
  frameIndex: number
  requestedSecond: number
  overlayText: string
  imagePath: string | null
  imageBase64: string | null
}

const PROVIDER_FRAME_LIMIT = 2
const LOCAL_VISION_MAX_TOKENS = 1200
const LOCAL_TEXT_CHAT_MAX_TOKENS = 900
const LOCAL_REPAIR_MAX_TOKENS = 500
const CLOUD_VISION_MAX_TOKENS = 320
const PROBE_MAX_TOKENS = 400
const CONNECTIVITY_PROBE_MAX_TOKENS = 24
const CONNECTIVITY_PROBE_TIMEOUT_MS = 8000
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAWSURBVBhXY/j///9/BgYGEGYAsf8DAFa7Cfdf9HzVAAAAAElFTkSuQmCC'


function buildStrictSystemPrompt(mode: Exclude<AiProviderMode, 'off'>) {
  return mode === 'local'
    ? 'You are a precise extraction assistant. Return exactly one valid JSON object. Do not output markdown fences, commentary, labels, chain-of-thought, or prose before or after the JSON. Never explain your reasoning. If evidence is weak, ambiguous, or missing, use null or an empty array instead of guessing. Never infer sensitive personal states from appearance alone. Treat user keyword context as relevance guidance, not as evidence.'
    : 'You are a precise multimodal extraction assistant. Return exactly one valid JSON object. Do not output markdown fences, commentary, labels, or prose before or after the JSON. Never explain your reasoning. If evidence is weak, ambiguous, or missing, use null or an empty array instead of guessing. Never infer sensitive personal states from appearance alone. Treat user keyword context as relevance guidance, not as evidence.'
}

function buildJsonResponseFormat() {
  return { type: 'json_object' as const }
}
function normalizeBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') {
    return value
  }

  if (value === 1) {
    return true
  }

  if (value === 0) {
    return false
  }

  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()

    if (['1', 'true', 'yes', 'y', 'on', '是'].includes(normalized)) {
      return true
    }

    if (['0', 'false', 'no', 'n', 'off', '否'].includes(normalized)) {
      return false
    }

    if (['null', 'none', 'unknown', 'uncertain', 'n/a', 'na', '不确定', '未知', '无'].includes(normalized)) {
      return null
    }
  }

  return null
}

function normalizeString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }

  const normalized = value.trim()
  return normalized || null
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }

  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
}

function dedupeStrings(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)))
}

function getProviderConfig(mode: Exclude<AiProviderMode, 'off'>): ProviderConfig {
  loadLocalEnvIfPresent()
  const settings = getRuntimeSettingsSnapshot()

  if (mode === 'local') {
    return {
      endpoint: settings.localAiEndpoint,
      apiKey: settings.localAiApiKey,
      label: settings.localAiLabel,
      model: settings.localAiModel,
    }
  }

  return {
    endpoint: settings.cloudAiEndpoint,
    apiKey: settings.cloudAiApiKey,
    label: settings.cloudAiLabel,
    model: settings.cloudAiModel,
  }
}

function inferProviderLabel(endpoint: string | null, configuredLabel: string | null) {
  if (configuredLabel) {
    return configuredLabel
  }

  if (!endpoint) {
    return null
  }

  try {
    const url = new URL(endpoint)
    return url.host
  } catch {
    return basename(endpoint)
  }
}

function resolveChatCompletionsUrl(endpoint: string) {
  const trimmed = endpoint.trim().replace(/\/+$/, '')

  if (/\/chat\/completions$/i.test(trimmed)) {
    return trimmed
  }

  if (/\/v1$/i.test(trimmed)) {
    return `${trimmed}/chat/completions`
  }

  if (/\/v1\//i.test(trimmed)) {
    return trimmed
  }

  return `${trimmed}/v1/chat/completions`
}


async function encodeFrame(frame: CapturedFrameRecord): Promise<EncodedFrame> {
  if (!frame.imagePath) {
    return {
      frameIndex: frame.frameIndex,
      requestedSecond: frame.requestedSecond,
      overlayText: frame.overlayText,
      imagePath: null,
      imageBase64: null,
    }
  }

  const imageBuffer = await readFile(frame.imagePath)

  return {
    frameIndex: frame.frameIndex,
    requestedSecond: frame.requestedSecond,
    overlayText: frame.overlayText,
    imagePath: frame.imagePath,
    imageBase64: imageBuffer.toString('base64'),
  }
}

function selectFramesForAnalysis(frames: EncodedFrame[]) {
  return [...frames]
    .sort((left, right) => {
      const leftScore = (left.imageBase64 ? 2 : 0) + (left.overlayText !== 'none' ? 1 : 0)
      const rightScore = (right.imageBase64 ? 2 : 0) + (right.overlayText !== 'none' ? 1 : 0)
      return rightScore - leftScore || left.frameIndex - right.frameIndex
    })
    .slice(0, PROVIDER_FRAME_LIMIT)
}

function buildSchemaPrompt() {
  return [
    'Return exactly one JSON object and no explanation.',
    'Use exactly these keys: isRealPerson, isRealisticStyle, sceneSummary, visibleActions, containsProduct, containsBaby, containsTextOverlay, isAiGenerated, matchedTerms, evidenceSources.',
    'Use booleans or null for boolean fields, including isAiGenerated.',
    'Use arrays of strings for visibleActions, matchedTerms, evidenceSources.',
    'Evidence sources may only be: caption, overlay_text, visual_only.',
    'Use null instead of guessing when evidence is weak or mixed.',
    'Do not infer sensitive personal states from appearance only.',
    'Do not treat the keyword context itself as evidence.',
    'Only use caption text, overlay text, transcript text, or directly visible scene evidence.',
    'matchedTerms must only include literal terms or short phrases directly supported by evidence; otherwise return [].',
    'Do not copy the keyword context into matchedTerms unless the same term is directly supported by evidence.',
    'visibleActions must only describe directly observable actions.',
    'sceneSummary must be short, concrete, and evidence-based.',
    'Example: {"isRealPerson":true,"isRealisticStyle":true,"sceneSummary":"single person indoors","visibleActions":["talking to camera"],"containsProduct":false,"containsBaby":false,"containsTextOverlay":true,"isAiGenerated":false,"matchedTerms":["pregnant"],"evidenceSources":["overlay_text"]}',
  ].join(' ')
}

function buildProfilePrompt(input: AnalyzeVideoInput) {
  const profile = input.analysisProfile
  if (!profile) {
    return ''
  }

  const sections = [
    profile.description.trim(),
    profile.promptInstructions.trim(),
    profile.jsonSchemaHint.trim()
      ? `Profile JSON guidance only. Do not relax required system keys. ${profile.jsonSchemaHint.trim()}`
      : '',
    profile.acceptanceNotes.trim(),
  ].filter(Boolean)

  return sections.join(' ')
}

function buildAnalysisPrompt(input: AnalyzeVideoInput, frames: EncodedFrame[]) {
  const frameText = frames.length
    ? frames
        .map(
          (frame) =>
            `Frame ${frame.frameIndex + 1} at ${frame.requestedSecond}s, overlay text: ${frame.overlayText || 'none'}.`,
        )
        .join(' ')
    : 'No frames were available.'

  return [
    `Video id: ${input.video.platformVideoId}.`,
    `Author: ${input.video.authorHandle ?? 'unknown'}.`,
    `Caption: ${input.video.caption ?? 'none'}.`,
    `Duration seconds: ${input.video.durationSeconds ?? 'unknown'}.`,
    `Published at: ${input.video.publishTimestamp ?? 'unknown'}.`,
    `Keyword context for relevance only: ${input.keywordContext ?? 'none'}.`,
    'Treat the keyword context as operator intent, not as direct evidence. Prioritize OCR/overlay text and caption text when returning matchedTerms and evidenceSources. Only use caption text, overlay text, transcript text, or directly visible image evidence.',
    buildProfilePrompt(input),
    frameText,
    buildSchemaPrompt(),
    'If OCR/overlay text is present, set containsTextOverlay to true and prefer those exact words over visual guesses when filling matchedTerms and evidenceSources.',
    'Keep sceneSummary concise, ideally under 12 words.',
    'Judge whether the content appears AI-generated, synthetic, avatar-based, heavily composited, or clearly non-camera-origin. Set isAiGenerated accordingly. Use false when it looks like a normal camera-captured real-world video.',
    'Only output the final JSON object.',
  ].join(' ')
}

function buildDecodingControls(mode: Exclude<AiProviderMode, 'off'>) {
  if (mode === 'local') {
    return {
      top_p: 0.1,
      frequency_penalty: 0,
      presence_penalty: 0,
      n: 1,
      stream: false,
    }
  }

  return {}
}

function buildProbePrompt() {
  return [
    'Return exactly one JSON object and no explanation.',
    'Use keys reachable, visionAccepted, note.',
    'Set reachable to true if the request reached the model.',
    'Set visionAccepted to true if the image input was processed successfully.',
    'Keep note short.',
  ].join(' ')
}

function buildRepairPrompt(sourceText: string) {
  const trimmedSource = sourceText.trim().slice(0, 5000)

  return [
    'Convert the following model output into exactly one valid JSON object.',
    'Do not explain anything. Do not add markdown fences. Do not add prose.',
    'Keep exactly these keys: isRealPerson, isRealisticStyle, sceneSummary, visibleActions, containsProduct, containsBaby, containsTextOverlay, isAiGenerated, matchedTerms, evidenceSources.',
    'Use booleans or null for boolean fields.',
    'Use arrays of strings for visibleActions, matchedTerms, evidenceSources.',
    'Use null or [] instead of guessing.',
    'Do not infer sensitive personal states from appearance only.',
    'Repair this content into JSON only:',
    trimmedSource,
  ].join(' ')
}

function buildOpenAiCompatibleRequest(options: {
  mode: Exclude<AiProviderMode, 'off'>
  model: string
  textPrompt: string
  frames: EncodedFrame[]
  maxTokens?: number
}) {
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: options.textPrompt }]

  for (const frame of options.frames) {
    if (!frame.imageBase64) {
      continue
    }

    content.push({
      type: 'image_url',
      image_url: {
        url: `data:image/png;base64,${frame.imageBase64}`,
      },
    })
  }

  const messages: Array<Record<string, unknown>> = []

  messages.push({
    role: 'system',
    content: buildStrictSystemPrompt(options.mode),
  })

  messages.push({
    role: 'user',
    content,
  })

  return {
    model: options.model,
    temperature: 0.0,
    ...buildDecodingControls(options.mode),
    max_tokens:
      options.maxTokens ?? (options.mode === 'local' ? LOCAL_VISION_MAX_TOKENS : CLOUD_VISION_MAX_TOKENS),
    response_format: buildJsonResponseFormat(),
    messages,
  }
}
function buildLocalTextChatRequest(options: {
  prompt: string
  model: string
  maxTokens?: number
}) {
  return buildOpenAiCompatibleRequest({
    mode: 'local',
    model: options.model,
    textPrompt: options.prompt,
    frames: [],
    maxTokens: options.maxTokens ?? LOCAL_TEXT_CHAT_MAX_TOKENS,
  })
}
function hasImageFrames(frames: EncodedFrame[]) {
  return frames.some((frame) => Boolean(frame.imageBase64))
}

export async function buildAiAnalysisPayload(input: AnalyzeVideoInput) {
  const encodedFrames = await Promise.all(input.frames.map((frame) => encodeFrame(frame)))
  const selectedFrames = selectFramesForAnalysis(encodedFrames)

  return {
    video: input.video,
    frames: encodedFrames,
    guidance: {
      returnJsonOnly: true,
      allowedOutputs: [
        'isRealPerson',
        'isRealisticStyle',
        'sceneSummary',
        'visibleActions',
        'containsProduct',
        'containsBaby',
        'containsTextOverlay',
        'isAiGenerated',
        'matchedTerms',
        'evidenceSources',
      ],
      disallowedOutputs: ['sensitive personal state inference from appearance only'],
    },
    providerRequest: {
      frameLimit: PROVIDER_FRAME_LIMIT,
      selectedFrames,
      prompt: buildAnalysisPrompt(input, selectedFrames),
    },
  }
}

function tryParseJsonObject(text: string) {
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
}

function extractBalancedJsonObjects(text: string) {
  const candidates: string[] = []
  let depth = 0
  let start = -1
  let inString = false
  let escaping = false

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]

    if (inString) {
      if (escaping) {
        escaping = false
      } else if (char === '\\') {
        escaping = true
      } else if (char === '"') {
        inString = false
      }
      continue
    }

    if (char === '"') {
      inString = true
      continue
    }

    if (char === '{') {
      if (depth === 0) {
        start = index
      }
      depth += 1
      continue
    }

    if (char === '}') {
      if (depth === 0) {
        continue
      }

      depth -= 1
      if (depth === 0 && start !== -1) {
        candidates.push(text.slice(start, index + 1))
        start = -1
      }
    }
  }

  return candidates
}

function extractJsonObject(text: string) {
  const direct = tryParseJsonObject(text.trim())
  if (direct) {
    return direct
  }

  const fencedMatches = text.matchAll(/`(?:json)?\s*([\s\S]*?)`/gi)
  for (const match of fencedMatches) {
    const fencedCandidate = match[1]?.trim()
    if (!fencedCandidate) {
      continue
    }

    const parsedFenced = tryParseJsonObject(fencedCandidate)
    if (parsedFenced) {
      return parsedFenced
    }

    for (const candidate of extractBalancedJsonObjects(fencedCandidate)) {
      const parsedCandidate = tryParseJsonObject(candidate)
      if (parsedCandidate) {
        return parsedCandidate
      }
    }
  }

  for (const candidate of extractBalancedJsonObjects(text)) {
    const parsedCandidate = tryParseJsonObject(candidate)
    if (parsedCandidate) {
      return parsedCandidate
    }
  }

  return null
}

function extractTextParts(value: unknown): string[] {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed ? [trimmed] : []
  }

  if (Array.isArray(value)) {
    return value.flatMap((part) => extractTextParts(part))
  }

  if (typeof value === 'object' && value) {
    const record = value as Record<string, unknown>
    return [
      ...extractTextParts(record.text),
      ...extractTextParts(record.content),
      ...extractTextParts(record.reasoning_content),
      ...extractTextParts(record.reasoning),
      ...extractTextParts(record.output_text),
    ]
  }

  return []
}

function extractMessageTextCandidates(raw: unknown) {
  const candidates: string[] = []

  if (
    typeof raw === 'object' &&
    raw &&
    'content' in raw &&
    typeof (raw as { content?: unknown }).content === 'string'
  ) {
    candidates.push((raw as { content: string }).content)
  }

  const choices =
    typeof raw === 'object' && raw && 'choices' in raw ? (raw as { choices?: unknown }).choices : null

  if (Array.isArray(choices)) {
    for (const choice of choices) {
      if (typeof choice !== 'object' || !choice) {
        continue
      }

      const choiceRecord = choice as Record<string, unknown>
      candidates.push(...extractTextParts(choiceRecord.text))
      candidates.push(...extractTextParts(choiceRecord.message))
      candidates.push(...extractTextParts(choiceRecord.delta))
    }
  }

  if (typeof raw === 'string') {
    candidates.push(raw)
  }

  return dedupeStrings(candidates.map((candidate) => candidate.trim()).filter(Boolean))
}

function extractMessageContent(raw: unknown) {
  const candidates = extractMessageTextCandidates(raw)
  return candidates[0] ?? null
}

function extractCompletionText(raw: unknown) {
  const candidates = extractMessageTextCandidates(raw)
  return candidates[0] ?? null
}

function extractStructuredPayload(raw: unknown) {
  const candidates = extractMessageTextCandidates(raw)

  for (const candidate of candidates) {
    const parsed = extractJsonObject(candidate)
    if (parsed) {
      return { parsed, sourceText: candidate }
    }
  }

  if (typeof raw === 'string') {
    const parsed = extractJsonObject(raw)
    if (parsed) {
      return { parsed, sourceText: raw }
    }
  }

  return { parsed: null, sourceText: candidates[0] ?? null }
}

function normalizeProviderResponse(
  mode: Exclude<AiProviderMode, 'off'>,
  providerLabel: string | null,
  raw: unknown,
): AiAnalysisExecutionResult {
  const { parsed: extractedJson, sourceText } = extractStructuredPayload(raw)

  if (!extractedJson) {
    const preview = normalizeString(sourceText)?.slice(0, 240)
    return {
      analysisStatus: 'failed',
      providerMode: mode,
      providerLabel,
      isRealPerson: null,
      isRealisticStyle: null,
      sceneSummary: null,
      visibleActions: [],
      containsProduct: null,
      containsBaby: null,
      containsTextOverlay: null,
      isAiGenerated: null,
      matchedTerms: [],
      evidenceSources: [],
      rawResultJson: JSON.stringify(raw),
      failureReason: preview
        ? `Provider response did not contain a parsable JSON analysis payload. Preview: ${preview}`
        : 'Provider response did not contain a parsable JSON analysis payload.',
    }
  }

  const source = extractedJson as Record<string, unknown>
  const matchedTerms = dedupeStrings(
    normalizeStringArray(source.matchedTerms ?? source.matched_terms ?? source.tags),
  )
  const evidenceSources = dedupeStrings(
    normalizeStringArray(source.evidenceSources ?? source.evidence_sources),
  )
  const visibleActions = dedupeStrings(
    normalizeStringArray(source.visibleActions ?? source.visible_actions),
  )

  return {
    analysisStatus: 'completed',
    providerMode: mode,
    providerLabel,
    isRealPerson: normalizeBoolean(source.isRealPerson ?? source.is_real_person),
    isRealisticStyle: normalizeBoolean(source.isRealisticStyle ?? source.is_realistic_style),
    sceneSummary: normalizeString(source.sceneSummary ?? source.scene_summary),
    visibleActions,
    containsProduct: normalizeBoolean(source.containsProduct ?? source.contains_product),
    containsBaby: normalizeBoolean(source.containsBaby ?? source.contains_baby),
    containsTextOverlay: normalizeBoolean(source.containsTextOverlay ?? source.contains_text_overlay),
    isAiGenerated: normalizeBoolean(source.isAiGenerated ?? source.is_ai_generated),
    matchedTerms,
    evidenceSources,
    rawResultJson: JSON.stringify(raw),
    failureReason: null,
  }
}
async function callJsonEndpoint(options: {
  resolvedEndpoint: string
  apiKey: string | null
  requestBody: Record<string, unknown>
  signal?: AbortSignal
}) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  }

  if (options.apiKey) {
    headers.authorization = `Bearer ${options.apiKey}`
  }

  return fetch(options.resolvedEndpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(options.requestBody),
    signal: options.signal,
  })
}


function shouldRetryWithoutJsonResponseFormat(status: number, responseText: string) {
  if (status !== 400 && status !== 422 && status !== 500) {
    return false
  }

  return /response_format|json_schema|json object|json_object|unsupported/i.test(responseText)
}

function removeJsonResponseFormat(requestBody: Record<string, unknown>) {
  const nextBody = { ...requestBody }
  delete nextBody.response_format
  return nextBody
}

async function callJsonEndpointWithJsonModeFallback(options: {
  resolvedEndpoint: string
  apiKey: string | null
  requestBody: Record<string, unknown>
  signal?: AbortSignal
}) {
  let response = await callJsonEndpoint(options)
  let responseText = await response.text()

  if (response.ok || !('response_format' in options.requestBody)) {
    return { response, responseText, usedJsonMode: 'response_format' in options.requestBody }
  }

  if (!shouldRetryWithoutJsonResponseFormat(response.status, responseText)) {
    return { response, responseText, usedJsonMode: true }
  }

  response = await callJsonEndpoint({
    resolvedEndpoint: options.resolvedEndpoint,
    apiKey: options.apiKey,
    requestBody: removeJsonResponseFormat(options.requestBody),
    signal: options.signal,
  })
  responseText = await response.text()

  return { response, responseText, usedJsonMode: false }
}

function getConnectivityAbortSignal() {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(CONNECTIVITY_PROBE_TIMEOUT_MS)
  }

  return undefined
}

async function attemptLocalAnalysisRepair(options: {
  raw: unknown
  rawText: string
  resolvedEndpoint: string
  apiKey: string | null
  model: string
  providerLabel: string | null
}) {
  const repairSource = extractStructuredPayload(options.raw).sourceText ?? options.rawText
  if (!repairSource) {
    return null
  }

  const requestBody = buildLocalTextChatRequest({
    model: options.model,
    prompt: buildRepairPrompt(repairSource),
    maxTokens: LOCAL_REPAIR_MAX_TOKENS,
  })

  const { response, responseText } = await callJsonEndpointWithJsonModeFallback({
    resolvedEndpoint: options.resolvedEndpoint,
    apiKey: options.apiKey,
    requestBody,
  })

  if (!response.ok) {
    return null
  }

  let repairRaw: unknown = responseText
  try {
    repairRaw = JSON.parse(responseText)
  } catch {
    repairRaw = responseText
  }

  const normalized = normalizeProviderResponse('local', options.providerLabel, repairRaw)
  return normalized.analysisStatus === 'completed' ? normalized : null
}

export async function runAiAnalysis(input: AnalyzeVideoInput): Promise<AiAnalysisExecutionResult> {
  const providerConfig = getProviderConfig(input.mode)
  const providerLabel = inferProviderLabel(providerConfig.endpoint, providerConfig.label)

  if (!providerConfig.endpoint) {
    return {
      analysisStatus: 'failed',
      providerMode: input.mode,
      providerLabel,
      isRealPerson: null,
      isRealisticStyle: null,
      sceneSummary: null,
      visibleActions: [],
      containsProduct: null,
      containsBaby: null,
      containsTextOverlay: null,
      isAiGenerated: null,
      matchedTerms: [],
      evidenceSources: [],
      rawResultJson: null,
      failureReason: `No endpoint configured for ${input.mode} AI analysis.`,
    }
  }

  if (!providerConfig.model) {
    return {
      analysisStatus: 'failed',
      providerMode: input.mode,
      providerLabel,
      isRealPerson: null,
      isRealisticStyle: null,
      sceneSummary: null,
      visibleActions: [],
      containsProduct: null,
      containsBaby: null,
      containsTextOverlay: null,
      isAiGenerated: null,
      matchedTerms: [],
      evidenceSources: [],
      rawResultJson: null,
      failureReason: `未为${input.mode === 'local' ? '本地' : '云端'} AI 分析配置模型。`,
    }
  }

  try {
    const payload = await buildAiAnalysisPayload(input)
    const useVisionPath = hasImageFrames(payload.providerRequest.selectedFrames)
    const resolvedEndpoint = resolveChatCompletionsUrl(providerConfig.endpoint)
    const requestBody = useVisionPath
      ? buildOpenAiCompatibleRequest({
          mode: input.mode,
          model: providerConfig.model,
          textPrompt: payload.providerRequest.prompt,
          frames: payload.providerRequest.selectedFrames,
        })
      : input.mode === 'local'
        ? buildLocalTextChatRequest({
            model: providerConfig.model,
            prompt: payload.providerRequest.prompt,
          })
        : buildOpenAiCompatibleRequest({
            mode: input.mode,
            model: providerConfig.model,
            textPrompt: payload.providerRequest.prompt,
            frames: [],
          })

    const { response, responseText } = await callJsonEndpointWithJsonModeFallback({
      resolvedEndpoint,
      apiKey: providerConfig.apiKey,
      requestBody,
    })
    if (!response.ok) {
      return {
        analysisStatus: 'failed',
        providerMode: input.mode,
        providerLabel,
        isRealPerson: null,
        isRealisticStyle: null,
        sceneSummary: null,
        visibleActions: [],
        containsProduct: null,
        containsBaby: null,
        containsTextOverlay: null,
        isAiGenerated: null,
        matchedTerms: [],
        evidenceSources: [],
        rawResultJson: responseText || null,
        failureReason: `AI 服务返回了 HTTP ${response.status}。`,
      }
    }

    let raw: unknown = responseText
    try {
      raw = JSON.parse(responseText)
    } catch {
      raw = responseText
    }

    const normalized = normalizeProviderResponse(input.mode, providerLabel, raw)
    if (normalized.analysisStatus === 'completed' || input.mode !== 'local') {
      return normalized
    }

    const repaired = await attemptLocalAnalysisRepair({
      raw,
      rawText: responseText,
      resolvedEndpoint,
      apiKey: providerConfig.apiKey,
      model: providerConfig.model,
      providerLabel,
    })

    return repaired ?? normalized
  } catch (error) {
    return {
      analysisStatus: 'failed',
      providerMode: input.mode,
      providerLabel,
      isRealPerson: null,
      isRealisticStyle: null,
      sceneSummary: null,
      visibleActions: [],
      containsProduct: null,
      containsBaby: null,
      containsTextOverlay: null,
      isAiGenerated: null,
      matchedTerms: [],
      evidenceSources: [],
      rawResultJson: null,
      failureReason: error instanceof Error ? error.message : '未知 AI 分析错误。',
    }
  }
}

export async function probeAiProvider(mode: Exclude<AiProviderMode, 'off'>): Promise<AiProviderProbeResult> {
  const providerConfig = getProviderConfig(mode)
  const providerLabel = inferProviderLabel(providerConfig.endpoint, providerConfig.label)

  if (!providerConfig.endpoint || !providerConfig.model) {
    return {
      success: false,
      providerMode: mode,
      providerLabel,
      resolvedEndpoint: providerConfig.endpoint ? resolveChatCompletionsUrl(providerConfig.endpoint) : null,
      model: providerConfig.model,
      latencyMs: null,
      visionSupported: null,
      detail: !providerConfig.endpoint
        ? `尚未配置${mode === 'local' ? '本地' : '云端'} AI 接口地址。`
        : `尚未配置${mode === 'local' ? '本地' : '云端'} AI 模型。`,
      rawPreview: null,
    }
  }

  const resolvedEndpoint = resolveChatCompletionsUrl(providerConfig.endpoint)
  const requestBody = buildOpenAiCompatibleRequest({
    mode,
    model: providerConfig.model,
    textPrompt: buildProbePrompt(),
    frames: [
      {
        frameIndex: 0,
        requestedSecond: 0,
        overlayText: 'probe-image',
        imagePath: null,
        imageBase64: TINY_PNG_BASE64,
      },
    ],
    maxTokens: PROBE_MAX_TOKENS,
  })

  const startedAt = performance.now()

  try {
    const { response, responseText: rawText } = await callJsonEndpointWithJsonModeFallback({
      resolvedEndpoint,
      apiKey: providerConfig.apiKey,
      requestBody,
    })
    const latencyMs = Math.round(performance.now() - startedAt)

    if (!response.ok) {
      return {
        success: false,
        providerMode: mode,
        providerLabel,
        resolvedEndpoint,
        model: providerConfig.model,
        latencyMs,
        visionSupported: null,
        detail: `探测请求返回了 HTTP ${response.status}。`,
        rawPreview: rawText.slice(0, 400),
      }
    }

    let parsed: unknown = rawText
    try {
      parsed = JSON.parse(rawText)
    } catch {
      parsed = rawText
    }

    const content = extractMessageContent(parsed) ?? extractCompletionText(parsed)
    const extracted = content ? extractJsonObject(content) : null

    return {
      success: Boolean(extracted),
      providerMode: mode,
      providerLabel,
      resolvedEndpoint,
      model: providerConfig.model,
      latencyMs,
      visionSupported: normalizeBoolean(extracted?.visionAccepted ?? extracted?.vision_accepted),
      detail: mode === 'local' ? `本地视觉探测成功，耗时 ${latencyMs}ms。` : `云端视觉探测成功，耗时 ${latencyMs}ms。`,
      rawPreview: rawText.slice(0, 400),
    }
  } catch (error) {
    return {
      success: false,
      providerMode: mode,
      providerLabel,
      resolvedEndpoint,
      model: providerConfig.model,
      latencyMs: Math.round(performance.now() - startedAt),
      visionSupported: null,
      detail: error instanceof Error ? error.message : '未知探测错误。',
      rawPreview: null,
    }
  }
}

export async function probeAiProviderConnectivity(
  mode: Exclude<AiProviderMode, 'off'>,
): Promise<AiProviderProbeResult> {
  const providerConfig = getProviderConfig(mode)
  const providerLabel = inferProviderLabel(providerConfig.endpoint, providerConfig.label)

  if (!providerConfig.endpoint || !providerConfig.model) {
    return {
      success: false,
      providerMode: mode,
      providerLabel,
      resolvedEndpoint: providerConfig.endpoint ? resolveChatCompletionsUrl(providerConfig.endpoint) : null,
      model: providerConfig.model,
      latencyMs: null,
      visionSupported: null,
      detail: !providerConfig.endpoint
        ? `尚未配置${mode === 'local' ? '本地' : '云端'} AI 接口地址。`
        : `尚未配置${mode === 'local' ? '本地' : '云端'} AI 模型。`,
      rawPreview: null,
    }
  }

  const resolvedEndpoint = resolveChatCompletionsUrl(providerConfig.endpoint)
  const requestBody = buildOpenAiCompatibleRequest({
    mode,
    model: providerConfig.model,
    textPrompt: 'Return exactly {"reachable":true}.',
    frames: [],
    maxTokens: CONNECTIVITY_PROBE_MAX_TOKENS,
  })
  const startedAt = performance.now()

  try {
    const { response, responseText: rawText } = await callJsonEndpointWithJsonModeFallback({
      resolvedEndpoint,
      apiKey: providerConfig.apiKey,
      requestBody,
      signal: getConnectivityAbortSignal(),
    })
    const latencyMs = Math.round(performance.now() - startedAt)

    return {
      success: response.ok,
      providerMode: mode,
      providerLabel,
      resolvedEndpoint,
      model: providerConfig.model,
      latencyMs,
      visionSupported: null,
      detail: response.ok
        ? `${mode === 'local' ? '本地' : '云端'} AI 接口可达，耗时 ${latencyMs}ms。`
        : `连通性请求返回了 HTTP ${response.status}。`,
      rawPreview: rawText.slice(0, 400),
    }
  } catch (error) {
    const latencyMs = Math.round(performance.now() - startedAt)

    return {
      success: false,
      providerMode: mode,
      providerLabel,
      resolvedEndpoint,
      model: providerConfig.model,
      latencyMs,
      visionSupported: null,
      detail: error instanceof Error ? error.message : 'AI 连通性检查失败。',
      rawPreview: null,
    }
  }
}































