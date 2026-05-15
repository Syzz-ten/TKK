import { NextResponse } from 'next/server'

import { getOcrReadiness } from '@/lib/runtime-readiness'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    ocr: getOcrReadiness(),
  })
}
