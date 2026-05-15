import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { getSessionStateMessage } from '../src/app/sessions/page'

const root = process.cwd()

function readProjectFile(path: string) {
  return readFileSync(join(root, path), 'utf8')
}

test('session refresh worker closes only its own spawned check page after terminal states', () => {
  const checkWorker = readProjectFile('scripts/check-session-state.ts')
  const manualLauncher = readProjectFile('scripts/manual-session-launcher.ts')

  assert.match(checkWorker, /closeSessionCheckWindow/)
  assert.match(checkWorker, /sessionBrowser\.launchMode !== 'spawned'/)
  assert.match(checkWorker, /await closeSessionCheckWindow\(sessionBrowser\)/)
  assert.match(checkWorker, /finally\s*{[\s\S]*await closeSessionCheckWindow\(sessionBrowser\)/)
  assert.doesNotMatch(manualLauncher, /closeSessionCheckWindow/)
  assert.doesNotMatch(manualLauncher, /\.close\(/)
})

test('session refresh worker writes terminal state for attach timeout and ordinary errors', () => {
  const checkWorker = readProjectFile('scripts/check-session-state.ts')

  assert.match(checkWorker, /error instanceof BrowserAttachTimeoutError/)
  assert.match(checkWorker, /loginState:\s*'uncertain'/)
  assert.match(checkWorker, /loginStateDetail:\s*'attach_failed'/)
  assert.match(checkWorker, /loginStateDetail:\s*'navigation_error'/)
  assert.match(checkWorker, /Session state check failed: \$\{formatWorkerErrorSummary\(error\)\}/)
  assert.match(checkWorker, /normalizedMessage\.length <= 160/)
  assert.match(checkWorker, /normalizedMessage\.slice\(0,\s*157\)/)
  assert.doesNotMatch(checkWorker, /message:\s*.*stack/)
})

test('session refresh worker uses one exit path and keeps DB writes inside main', () => {
  const checkWorker = readProjectFile('scripts/check-session-state.ts')
  const outerCatch = checkWorker.slice(checkWorker.indexOf('main().catch'))

  assert.match(checkWorker, /async function main\(\)[\s\S]*try\s*{[\s\S]*catch \(error\)[\s\S]*finally/)
  assert.match(checkWorker, /finishProcess\(exitCode/)
  assert.match(outerCatch, /console\.error\(error\)/)
  assert.doesNotMatch(outerCatch, /updateSessionProfileLoginState/)
})

test('sessions page auto-refreshes only for explicit state-check workers', () => {
  const page = readProjectFile('src/app/sessions/page.tsx')
  const autoRefresh = readProjectFile('src/app/sessions/auto-refresh.tsx')
  const actions = readProjectFile('src/lib/actions.ts')
  const checkWorker = readProjectFile('scripts/check-session-state.ts')

  assert.match(page, /SessionsAutoRefresh/)
  assert.match(page, /function isSessionStateCheckInProgress/)
  assert.match(page, /session\.loginStateDetail === 'state_checking'/)
  assert.doesNotMatch(page, /sessions\.some\(\(session\) => session\.loginState === 'checking'\)/)
  assert.match(autoRefresh, /router\.refresh\(\)/)
  assert.match(autoRefresh, /setInterval/)
  assert.match(autoRefresh, /data-testid="sessions-auto-refresh"/)
  assert.match(checkWorker, /loginStateDetail:\s*'state_checking'/)
  assert.match(actions, /function launchSessionForManualLogin[\s\S]*loginState:\s*'checking'[\s\S]*loginStateDetail:\s*'unknown'/)
})

test('sessions page uses explicit uncertain-state wording and next-step guidance', () => {
  const page = readProjectFile('src/app/sessions/page.tsx')
  const i18n = readProjectFile('src/lib/i18n.ts')

  assert.match(i18n, /uncertain:\s*'未确认可用'/)
  assert.match(i18n, /page_not_stable:\s*'页面未稳定'/)
  assert.match(
    page,
    /检查窗口已经打开，但页面没有稳定到可判断状态。请稍后再刷新，或重新打开并登录。/,
  )
  assert.match(page, /登录状态未确认可用。请重新打开并登录，或切到 TikTok 搜索\/播放页后再次刷新状态。/)
})

function sessionStateMessageFixture(overrides: {
  loginState: string
  loginStateDetail: string
  loginStateMessage?: string | null
}) {
  return {
    loginState: overrides.loginState,
    loginStateDetail: overrides.loginStateDetail,
    loginStateMessage: overrides.loginStateMessage ?? null,
  } as never
}

test('sessions page prioritizes state-check semantic messages over raw worker messages', () => {
  const pageNotStable = getSessionStateMessage(
    sessionStateMessageFixture({
      loginState: 'uncertain',
      loginStateDetail: 'page_not_stable',
      loginStateMessage: 'The saved browser profile was opened, but the TikTok page did not stabilize.',
    }),
    'zh-CN',
  )
  assert.match(pageNotStable, /页面没有稳定到可判断状态/)
  assert.match(pageNotStable, /状态摘要：The saved browser profile was opened/)
  assert.doesNotMatch(pageNotStable, /^The saved browser profile was opened/)

  const navigationError = getSessionStateMessage(
    sessionStateMessageFixture({
      loginState: 'uncertain',
      loginStateDetail: 'navigation_error',
      loginStateMessage: 'Session state check failed: target page crashed while navigating.',
    }),
    'zh-CN',
  )
  assert.match(navigationError, /worker 启动或导航失败/)
  assert.match(navigationError, /状态摘要：Session state check failed/)
  assert.doesNotMatch(navigationError, /^Session state check failed/)
})

test('sessions page keeps manual-login message as the primary status copy', () => {
  const message = getSessionStateMessage(
    sessionStateMessageFixture({
      loginState: 'checking',
      loginStateDetail: 'unknown',
      loginStateMessage: '已在 TikTok 首页打开保存的浏览器档案。请在该窗口完成手动登录，然后点击“刷新状态”验证会话。',
    }),
    'zh-CN',
  )

  assert.equal(
    message,
    '已在 TikTok 首页打开保存的浏览器档案。请在该窗口完成手动登录，然后点击“刷新状态”验证会话。',
  )
})
