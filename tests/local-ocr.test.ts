import test from 'node:test'
import assert from 'node:assert/strict'

import {
  getOcrLanguageCandidates,
  getOcrPsmCandidates,
  getTesseractCommand,
  normalizeOcrText,
  pickBestOcrCandidate,
} from '../src/lib/ocr/local-ocr'

test('normalizeOcrText collapses whitespace and line breaks', () => {
  assert.equal(normalizeOcrText('How I was\n\nfeeling at 6 weeks pregnant  '), 'How I was feeling at 6 weeks pregnant')
})

test('normalizeOcrText removes duplicate OCR lines and normalizes punctuation spacing', () => {
  assert.equal(
    normalizeOcrText('How I was feeling at 6 weeks pregnant\nHow I was feeling at 6 weeks pregnant\nHello , world !'),
    'How I was feeling at 6 weeks pregnant Hello, world!',
  )
})

test('normalizeOcrText normalizes common OCR glyph noise', () => {
  assert.equal(normalizeOcrText('He|lo — world'), 'HeIlo - world')
})

test('normalizeOcrText returns null for empty OCR output', () => {
  assert.equal(normalizeOcrText('   \n  '), null)
})

test('pickBestOcrCandidate prefers the richer OCR candidate', () => {
  const best = pickBestOcrCandidate([
    { psm: 6, language: 'eng', text: 'I I I I' },
    { psm: 11, language: 'eng', text: 'How I was feeling at 6 weeks pregnant' },
  ])

  assert.equal(best?.psm, 11)
  assert.equal(best?.text, 'How I was feeling at 6 weeks pregnant')
})

test('getOcrLanguageCandidates expands the configured language with sensible fallbacks', () => {
  const previousValue = process.env.TKCCLTO_OCR_LANG
  process.env.TKCCLTO_OCR_LANG = 'chi_sim'

  assert.deepEqual(getOcrLanguageCandidates(), ['chi_sim', 'chi_sim+eng', 'eng'])

  process.env.TKCCLTO_OCR_LANG = previousValue
})

test('getOcrPsmCandidates uses denser layouts for page context captures', () => {
  assert.deepEqual(getOcrPsmCandidates('page_context'), [3, 4, 6, 11])
  assert.deepEqual(getOcrPsmCandidates('video_frame'), [6, 7, 11, 13])
})

test('getTesseractCommand prefers configured executable path', () => {
  const previousValue = process.env.TKCCLTO_TESSERACT_PATH
  process.env.TKCCLTO_TESSERACT_PATH = 'C:/Tools/Tesseract/tesseract.exe'

  assert.equal(getTesseractCommand(), 'C:/Tools/Tesseract/tesseract.exe')

  process.env.TKCCLTO_TESSERACT_PATH = previousValue
})
