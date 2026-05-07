import { NextResponse } from 'next/server'

import { listCrawlSessions } from '@/lib/repository'

export function GET() {
  return NextResponse.json({
    items: listCrawlSessions(20),
    generatedAt: new Date().toISOString(),
  })
}
