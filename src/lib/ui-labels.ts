import type { Locale } from '@/lib/i18n'

function isChinese(locale: Locale) {
  return locale === 'zh-CN'
}

export function localizeSessionName(value: string, locale: Locale) {
  if (!isChinese(locale)) {
    return value
  }

  const mapping: Record<string, string> = {
    'TikTok Edge Clean Login': 'TikTok Edge 干净登录档案',
    'TikTok Local Vision': 'TikTok 本地视觉验证',
    'TikTok Chrome Clean Login': 'TikTok Chrome 干净登录档案',
    'TikTok Edge Vision': 'TikTok Edge 视觉验证',
  }

  return mapping[value] ?? value
}

export function localizeSessionNote(value: string | null | undefined, locale: Locale) {
  if (!value || !isChinese(locale)) {
    return value ?? ''
  }

  const mapping: Record<string, string> = {
    'Created for clean manual TikTok login before binding crawl tasks.':
      '用于在绑定采集任务前，先完成一次干净的 TikTok 手动登录。',
    'Created for clean manual TikTok login verification in Chrome before binding crawl tasks.':
      '用于在绑定采集任务前，先完成一次 Chrome 干净登录验证。',
  }

  return mapping[value] ?? value
}

export function localizeSessionMessage(value: string | null | undefined, locale: Locale) {
  if (!value || !isChinese(locale)) {
    return value ?? ''
  }

  const mapping: Record<string, string> = {
    'Opened the saved browser profile on the TikTok home page. Finish manual login in that window, then use refresh status to verify the session.':
      '已在 TikTok 首页打开保存的浏览器档案。请在该窗口完成手动登录，然后点击“刷新状态”验证会话。',
    'TikTok is asking for login before this saved session can be used again.':
      'TikTok 当前要求重新登录，这个保存的会话要重新验证后才能继续使用。',
    'The saved browser profile was opened, but the TikTok page did not stabilize into a clearly reusable state yet.':
      '已打开 TikTok，但当前页面还不能确认可用于搜索或播放。请重新打开并登录，或切到 TikTok 搜索/播放页后再次刷新状态。',
    'The login state is not yet confirmed usable. Reopen and log in again, or switch to a TikTok search/playback page and refresh status.':
      '登录状态未确认可用。请重新打开并登录，或切到 TikTok 搜索/播放页后再次刷新状态。',
    'Reused the existing session profile for this account.':
      '已复用这个账号已有的会话档案。',
  }

  return mapping[value] ?? value
}
