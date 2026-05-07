'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { LanguageToggle } from '@/components/language-toggle'
import { getDictionary, type Locale } from '@/lib/i18n'

export function AppShell({ children, locale }: { children: ReactNode; locale: Locale }) {
  const pathname = usePathname()
  const copy = getDictionary(locale)
  const links = [
    { href: '/', label: copy.shell.nav.dashboard },
    { href: '/sessions', label: copy.shell.nav.sessions },
    { href: '/tasks', label: copy.shell.nav.tasks },
    { href: '/videos', label: copy.shell.nav.videos },
    { href: '/evaluations', label: copy.shell.nav.evaluations },
    { href: '/accounts', label: copy.shell.nav.accounts },
  ]

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block">
          <p className="eyebrow">TKCCLTO</p>
          <h1>{copy.shell.title}</h1>
          <p className="subtle-copy">{copy.shell.description}</p>
        </div>
        <LanguageToggle
          locale={locale}
          label={copy.shell.language.label}
          zhLabel={copy.shell.language.zh}
          enLabel={copy.shell.language.en}
        />
        <nav className="nav-list" aria-label="Primary">
          {links.map((link) => {
            const isActive = pathname === link.href
            return (
              <Link
                key={link.href}
                href={link.href}
                className={isActive ? 'nav-link nav-link-active' : 'nav-link'}
              >
                {link.label}
              </Link>
            )
          })}
        </nav>
      </aside>
      <main className="main-column">{children}</main>
    </div>
  )
}




