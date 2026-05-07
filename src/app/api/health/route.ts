import { NextResponse } from 'next/server'

import { getDashboardSummary } from '@/lib/repository'
import { getRuntimeReadiness } from '@/lib/runtime-readiness'

export function GET() {
  return NextResponse.json({
    status: 'ok',
    generatedAt: new Date().toISOString(),
    summary: getDashboardSummary(),
    runtime: getRuntimeReadiness(),
  })
}
