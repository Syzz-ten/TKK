'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

export function SessionsAutoRefresh({
  enabled,
  intervalMs = 2500,
}: {
  enabled: boolean
  intervalMs?: number
}) {
  const router = useRouter()

  useEffect(() => {
    if (!enabled) {
      return undefined
    }

    const timer = window.setInterval(() => {
      router.refresh()
    }, intervalMs)

    return () => window.clearInterval(timer)
  }, [enabled, intervalMs, router])

  return (
    <span
      aria-hidden="true"
      data-enabled={enabled ? 'true' : 'false'}
      data-testid="sessions-auto-refresh"
      hidden
    />
  )
}
