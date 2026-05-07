export type EvidenceAgreement = 'supported' | 'needs_review' | 'ocr_only' | 'unavailable'

export interface EvidenceAgreementDetails {
  status: EvidenceAgreement
  supportedTerms: string[]
  missingTerms: string[]
  combinedOverlayText: string | null
}

export function normalizeEvidenceText(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function getEvidenceAgreementDetails(
  overlayTexts: string[],
  matchedTerms: string[],
  evidenceSources: string[],
): EvidenceAgreementDetails {
  const meaningfulOverlayTexts = overlayTexts.filter((value) => value && value !== 'none')
  if (meaningfulOverlayTexts.length === 0) {
    return {
      status: 'unavailable',
      supportedTerms: [],
      missingTerms: [],
      combinedOverlayText: null,
    }
  }

  const combinedOverlayText = normalizeEvidenceText(meaningfulOverlayTexts.join(' '))
  if (!combinedOverlayText) {
    return {
      status: 'unavailable',
      supportedTerms: [],
      missingTerms: [],
      combinedOverlayText: null,
    }
  }

  const normalizedTerms = matchedTerms
    .map((term) => ({ raw: term, normalized: normalizeEvidenceText(term) }))
    .filter((term) => term.normalized)

  if (normalizedTerms.length === 0) {
    return {
      status: 'ocr_only',
      supportedTerms: [],
      missingTerms: [],
      combinedOverlayText,
    }
  }

  const supportedTerms = normalizedTerms
    .filter((term) => combinedOverlayText.includes(term.normalized))
    .map((term) => term.raw)
  const missingTerms = normalizedTerms
    .filter((term) => !combinedOverlayText.includes(term.normalized))
    .map((term) => term.raw)

  if (!evidenceSources.includes('overlay_text')) {
    return {
      status: 'needs_review',
      supportedTerms,
      missingTerms,
      combinedOverlayText,
    }
  }

  return {
    status: missingTerms.length === 0 ? 'supported' : 'needs_review',
    supportedTerms,
    missingTerms,
    combinedOverlayText,
  }
}