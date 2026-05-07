import { cookies } from 'next/headers'

import { LOCALE_COOKIE, type Locale } from '@/lib/i18n'

export async function getCurrentLocale(): Promise<Locale> {
  const cookieStore = await cookies()
  const cookieValue = cookieStore.get(LOCALE_COOKIE)?.value
  return cookieValue === 'en' ? 'en' : 'zh-CN'
}
