import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { AppShell } from '@/components/app-shell'
import { getCurrentLocale } from '@/lib/i18n.server'

import './globals.css'

export const metadata: Metadata = {
  title: 'TKCCLTO',
  description: 'Local operator workflow for TikTok candidate discovery and review.',
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getCurrentLocale()

  return (
    <html lang={locale}>
      <body>
        <AppShell locale={locale}>{children}</AppShell>
      </body>
    </html>
  )
}

