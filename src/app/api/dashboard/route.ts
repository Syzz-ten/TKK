import { NextResponse } from 'next/server'

import { getDashboardData } from '@/lib/repository'

export function GET() {
  return NextResponse.json(getDashboardData())
}
