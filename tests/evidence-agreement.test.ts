import test from 'node:test'
import assert from 'node:assert/strict'

import { getEvidenceAgreementDetails, normalizeEvidenceText } from '../src/lib/domain/evidence-agreement'

test('normalizeEvidenceText lowercases and strips punctuation noise', () => {
  assert.equal(normalizeEvidenceText('How, I was feeling at 6 weeks pregnant!'), 'how i was feeling at 6 weeks pregnant')
})

test('getEvidenceAgreementDetails marks supported when OCR text covers all overlay-based matched terms', () => {
  const result = getEvidenceAgreementDetails(
    ['How I was feeling at 6 weeks pregnant'],
    ['6 weeks', 'pregnant'],
    ['overlay_text'],
  )

  assert.equal(result.status, 'supported')
  assert.deepEqual(result.supportedTerms, ['6 weeks', 'pregnant'])
  assert.deepEqual(result.missingTerms, [])
})

test('getEvidenceAgreementDetails marks needs_review when overlay evidence is claimed but terms are missing', () => {
  const result = getEvidenceAgreementDetails(
    ['How I was feeling today'],
    ['pregnant'],
    ['overlay_text'],
  )

  assert.equal(result.status, 'needs_review')
  assert.deepEqual(result.supportedTerms, [])
  assert.deepEqual(result.missingTerms, ['pregnant'])
})

test('getEvidenceAgreementDetails marks ocr_only when OCR text exists but AI matched nothing', () => {
  const result = getEvidenceAgreementDetails(
    ['How I was feeling today'],
    [],
    ['overlay_text'],
  )

  assert.equal(result.status, 'ocr_only')
})

test('getEvidenceAgreementDetails marks unavailable when no text evidence exists', () => {
  const result = getEvidenceAgreementDetails(['none'], ['pregnant'], ['overlay_text'])

  assert.equal(result.status, 'unavailable')
  assert.equal(result.combinedOverlayText, null)
})