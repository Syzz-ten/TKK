'use client'

import { useTransition } from 'react'

import { LOCALE_COOKIE, type Locale } from '@/lib/i18n'

export function LanguageToggle({
  locale,
  label,
  zhLabel,
  enLabel,
}: {
  locale: Locale
  label: string
  zhLabel: string
  enLabel: string
}) {
  const [isPending, startTransition] = useTransition()

  function switchLocale(nextLocale: Locale) {
    document.cookie = `${LOCALE_COOKIE}=${nextLocale}; path=/; max-age=31536000; samesite=lax`
    startTransition(() => {
      window.location.reload()
    })
  }

  return (
    <div className="language-toggle" aria-label={label}>
      <span className="language-label">{label}</span>
      <div className="language-actions">
        <button
          type="button"
          className={locale === 'zh-CN' ? 'language-button language-button-active' : 'language-button'}
          onClick={() => switchLocale('zh-CN')}
          disabled={isPending}
        >
          {zhLabel}
        </button>
        <button
          type="button"
          className={locale === 'en' ? 'language-button language-button-active' : 'language-button'}
          onClick={() => switchLocale('en')}
          disabled={isPending}
        >
          {enLabel}
        </button>
      </div>
    </div>
  )
}
