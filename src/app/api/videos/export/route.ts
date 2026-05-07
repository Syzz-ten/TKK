import { NextResponse } from 'next/server'

import { buildReviewExportCsv, filterReviewRows, type ExportAiFilter, type ExportEvaluationFilter } from '@/lib/domain/review-export'
import { getReviewInsights } from '@/lib/repository'

function normalizeAiFilter(value: string | null): ExportAiFilter {
  return value === 'only_ai' || value === 'hide_ai' ? value : 'all'
}

function normalizeEvaluationFilter(value: string | null): ExportEvaluationFilter {
  return value === 'accepted' || value === 'rejected' || value === 'uncertain' || value === 'unevaluated'
    ? value
    : 'all'
}

export function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const aiFilter = normalizeAiFilter(searchParams.get('aiFilter'))
  const evaluationFilter = normalizeEvaluationFilter(searchParams.get('evaluationFilter'))
  const rows = filterReviewRows(getReviewInsights(500), aiFilter, evaluationFilter)
  const csv = buildReviewExportCsv(rows)
  const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="tkcclto-review-${timestamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
