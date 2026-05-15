import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

import { probeAiProvider, probeAiProviderConnectivity } from '@/lib/ai/provider'

export const dynamic = 'force-dynamic'

function isAiProvider(value: string | null): value is 'local' | 'cloud' {
  return value === 'local' || value === 'cloud'
}

function isProbeKind(value: string | null): value is 'connectivity' | 'vision' {
  return value === 'connectivity' || value === 'vision'
}

export async function GET(request: NextRequest) {
  const provider = request.nextUrl.searchParams.get('provider')
  const kind = request.nextUrl.searchParams.get('kind')

  if (provider !== null || kind !== null) {
    if (!isAiProvider(provider)) {
      return NextResponse.json({ error: 'provider must be local or cloud' }, { status: 400 })
    }

    if (!isProbeKind(kind)) {
      return NextResponse.json({ error: 'kind must be connectivity or vision' }, { status: 400 })
    }

    const result =
      kind === 'connectivity'
        ? await probeAiProviderConnectivity(provider)
        : await probeAiProvider(provider)

    return NextResponse.json({
      generatedAt: new Date().toISOString(),
      provider,
      kind,
      result,
    })
  }

  const [local, cloud] = await Promise.all([probeAiProvider('local'), probeAiProvider('cloud')])

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    local,
    cloud,
  })
}
