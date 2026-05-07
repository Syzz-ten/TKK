import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type { SessionBrowserEngine } from '@/lib/types'

function getExecutableCandidates(engine: SessionBrowserEngine) {
  if (engine === 'chrome') {
    return [
      process.env.PLAYWRIGHT_CHROME_EXECUTABLE,
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ].filter(Boolean) as string[]
  }

  if (engine === 'msedge') {
    return [
      process.env.PLAYWRIGHT_MSEDGE_EXECUTABLE,
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ].filter(Boolean) as string[]
  }

  return [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    process.env.PLAYWRIGHT_CHROME_EXECUTABLE,
    process.env.PLAYWRIGHT_MSEDGE_EXECUTABLE,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean) as string[]
}

export function getBrowserExecutablePath(engine: SessionBrowserEngine) {
  return getExecutableCandidates(engine).find((candidate) => existsSync(candidate)) ?? null
}

export function getBrowserProfilesRoot() {
  const configuredRoot = process.env.TKCCLTO_BROWSER_PROFILES_ROOT?.trim()
  const defaultRoot =
    process.env.LOCALAPPDATA?.trim()
      ? join(process.env.LOCALAPPDATA, 'TKCCLTO', 'browser-profiles')
      : join(process.cwd(), '.data', 'browser-profiles')
  const root = configuredRoot || defaultRoot
  mkdirSync(root, { recursive: true })
  return root
}

export function getSessionProfilePath(profileDirName: string) {
  const path = join(getBrowserProfilesRoot(), profileDirName)
  mkdirSync(path, { recursive: true })
  return path
}

export function buildTikTokSearchUrl(keywordText: string) {
  const normalizedKeyword = keywordText.trim()
  if (!normalizedKeyword) {
    return 'https://www.tiktok.com/'
  }

  return `https://www.tiktok.com/search?q=${encodeURIComponent(normalizedKeyword)}`
}

