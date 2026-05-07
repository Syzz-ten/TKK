import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

import type { CapturedFrameRecord } from '@/lib/tiktok/frame-capture'
import { getRuntimeSettingsSnapshot } from '@/lib/runtime-settings'

const execFileAsync = promisify(execFile)

export interface OcrEnrichmentResult {
  frames: CapturedFrameRecord[]
  mode: 'tesseract' | 'hint_only'
  appliedCount: number
}

interface OcrCandidate {
  text: string | null
  psm: number
  language: string
}

function getConfiguredTesseractPath() {
  return getRuntimeSettingsSnapshot().ocrCommand
}

export function getTesseractCommand() {
  const configuredPath = getConfiguredTesseractPath()
  if (!configuredPath) {
    return 'tesseract'
  }

  return configuredPath
}

export function getOcrLanguageCandidates() {
  const configured = getRuntimeSettingsSnapshot().ocrLanguage || 'eng'
  const candidates = [configured]

  if (!configured.includes('eng')) {
    candidates.push(`${configured}+eng`)
  }

  if (configured !== 'eng') {
    candidates.push('eng')
  }

  return Array.from(new Set(candidates.filter(Boolean)))
}

export function getOcrPsmCandidates(captureScope: CapturedFrameRecord['captureScope']) {
  if (captureScope === 'page_context') {
    return [3, 4, 6, 11]
  }

  return [6, 7, 11, 13]
}

function normalizeOcrLine(value: string) {
  return value
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[|¦]/g, 'I')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim()
}

export function normalizeOcrText(value: string | null | undefined) {
  const lines = (value ?? '')
    .split(/\r?\n/g)
    .map((line) => normalizeOcrLine(line))
    .filter(Boolean)

  const dedupedLines: string[] = []
  for (const line of lines) {
    const normalizedKey = line.toLowerCase()
    if (dedupedLines.some((existing) => existing.toLowerCase() === normalizedKey)) {
      continue
    }

    dedupedLines.push(line)
  }

  const normalized = dedupedLines.join(' ').replace(/\s+/g, ' ').trim()
  return normalized || null
}

function getOcrCandidateScore(value: string | null) {
  if (!value) {
    return -1
  }

  const normalized = value.trim()
  if (!normalized) {
    return -1
  }

  const alphaNumericCharacters = (normalized.match(/[\p{L}\p{N}]/gu) ?? []).length
  const wordCount = normalized.split(/\s+/).filter(Boolean).length
  const uniqueCharacters = new Set(normalized.toLowerCase().split('')).size
  const punctuationPenalty = (normalized.match(/[^\p{L}\p{N}\s]/gu) ?? []).length * 0.15
  const repeatedCharacterPenalty = /(.)\1{4,}/u.test(normalized) ? 4 : 0

  return alphaNumericCharacters + wordCount * 1.5 + uniqueCharacters * 0.1 - punctuationPenalty - repeatedCharacterPenalty
}

function pickBestOverlayText(ocrText: string | null, hintText: string | null) {
  if (!ocrText && !hintText) {
    return 'none'
  }

  if (!ocrText) {
    return hintText ?? 'none'
  }

  if (!hintText) {
    return ocrText
  }

  const ocrLower = ocrText.toLowerCase()
  const hintLower = hintText.toLowerCase()

  if (ocrLower === hintLower) {
    return ocrText
  }

  if (ocrLower.includes(hintLower)) {
    return ocrText
  }

  if (hintLower.includes(ocrLower)) {
    return hintText
  }

  return ocrText.length >= hintText.length ? ocrText : hintText
}

export function pickBestOcrCandidate(candidates: OcrCandidate[]) {
  return [...candidates]
    .sort(
      (left, right) =>
        getOcrCandidateScore(right.text) - getOcrCandidateScore(left.text) || left.psm - right.psm || left.language.localeCompare(right.language),
    )[0] ?? null
}

async function runTesseract(imagePath: string, psm: number, language: string) {
  const command = getTesseractCommand()
  const args = [
    imagePath,
    'stdout',
    '--psm',
    String(psm),
    '-l',
    language,
    '-c',
    'preserve_interword_spaces=1',
  ]

  try {
    const { stdout } = await execFileAsync(command, args, {
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    })

    return normalizeOcrText(stdout)
  } catch (error) {
    const maybeError = error as NodeJS.ErrnoException
    if (maybeError?.code === 'ENOENT') {
      return null
    }

    return null
  }
}

async function runTesseractBestEffort(frame: CapturedFrameRecord) {
  const languages = getOcrLanguageCandidates()
  const psmCandidates = getOcrPsmCandidates(frame.captureScope)
  const imagePath = join(process.cwd(), frame.imagePath ?? '')
  const candidates = await Promise.all(
    languages.flatMap((language) =>
      psmCandidates.map(async (psm) => ({
        psm,
        language,
        text: await runTesseract(imagePath, psm, language),
      })),
    ),
  )

  return pickBestOcrCandidate(candidates)?.text ?? null
}

export async function enrichFramesWithLocalOcr(frames: CapturedFrameRecord[]): Promise<OcrEnrichmentResult> {
  const configuredPath = getConfiguredTesseractPath()
  if (configuredPath && !existsSync(configuredPath)) {
    return {
      frames,
      mode: 'hint_only',
      appliedCount: 0,
    }
  }

  let appliedCount = 0
  let usedTesseract = false
  const nextFrames: CapturedFrameRecord[] = []

  for (const frame of frames) {
    const normalizedHintText = normalizeOcrText(frame.overlayText)

    if (!frame.imagePath) {
      nextFrames.push({
        ...frame,
        overlayText: normalizedHintText ?? 'none',
      })
      continue
    }

    const ocrText = await runTesseractBestEffort(frame)
    const mergedOverlayText = pickBestOverlayText(ocrText, normalizedHintText)

    if (ocrText) {
      usedTesseract = true
      appliedCount += 1
    }

    nextFrames.push({
      ...frame,
      overlayText: mergedOverlayText,
    })
  }

  return {
    frames: nextFrames,
    mode: usedTesseract ? 'tesseract' : 'hint_only',
    appliedCount,
  }
}
