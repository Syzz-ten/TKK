import { NextResponse } from 'next/server'

import { probeAiProvider } from '@/lib/ai/provider'

export const dynamic = 'force-dynamic'

export async function GET() {
  const [local, cloud] = await Promise.all([probeAiProvider('local'), probeAiProvider('cloud')])

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    local,
    cloud,
  })
}
