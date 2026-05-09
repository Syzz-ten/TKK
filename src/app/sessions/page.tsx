import {
  createSessionProfileAction,
  hideSessionProfileAction,
  launchSessionBrowserAction,
  refreshSessionLoginStateAction,
  setActiveSessionProfileAction,
  updateSessionProfileAction,
} from '@/lib/actions'
import { getDictionary, getStatusLabel } from '@/lib/i18n'
import { getCurrentLocale } from '@/lib/i18n.server'
import { listSessionProfiles } from '@/lib/repository'
import { PendingSubmitButton } from '@/components/pending-submit-button'
import { localizeSessionMessage, localizeSessionName, localizeSessionNote } from '@/lib/ui-labels'

export const dynamic = 'force-dynamic'

function normalizeQueryValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] ?? ''
  }

  return value ?? ''
}

function getBrowserEngineLabel(
  engine: 'chromium' | 'chrome' | 'msedge',
  sessionCopy: ReturnType<typeof getDictionary>['sessions'],
) {
  if (engine === 'chrome') {
    return sessionCopy.options.chrome
  }

  if (engine === 'msedge') {
    return sessionCopy.options.msedge
  }

  return sessionCopy.options.chromium
}

function getSessionsActionErrorNotice(code: string, locale: 'zh-CN' | 'en') {
  const notices: Record<string, { title: string; message: string }> =
    locale === 'zh-CN'
      ? {
          missing_session_name: {
            title: '会话名称不能为空。',
            message: '请输入会话档案名称后再保存。',
          },
          missing_session_id: {
            title: '没有找到要操作的会话。',
            message: '请刷新页面后重新选择会话档案。',
          },
          session_not_found: {
            title: '会话档案不存在或已不可用。',
            message: '页面上的会话信息可能已经过期。请刷新页面后重新选择。',
          },
        }
      : {
          missing_session_name: {
            title: 'Session name is required.',
            message: 'Enter a session profile name before saving.',
          },
          missing_session_id: {
            title: 'No session profile was selected.',
            message: 'Refresh the page and choose a session profile again.',
          },
          session_not_found: {
            title: 'The session profile no longer exists.',
            message: 'The page may be stale. Refresh and choose an existing profile.',
          },
        }

  return notices[code] ?? null
}

export default async function SessionsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const locale = await getCurrentLocale()
  const copy = getDictionary(locale)
  const common = copy.common
  const sessionCopy = copy.sessions
  const actionPendingLabel = locale === 'zh-CN' ? '处理中...' : 'Working...'
  const resolvedSearchParams = (await searchParams) ?? {}
  const sessionSaved = normalizeQueryValue(resolvedSearchParams.sessionSaved) === '1'
  const actionError = normalizeQueryValue(resolvedSearchParams.actionError)
  const actionErrorNotice = getSessionsActionErrorNotice(actionError, locale)
  const sessions = listSessionProfiles()

  return (
    <div className="page-stack">
      <section className="page-hero">
        <div>
          <p className="eyebrow">{sessionCopy.eyebrow}</p>
          <h1>{sessionCopy.title}</h1>
          <p className="subtle-copy">{sessionCopy.description}</p>
        </div>
      </section>

      {actionErrorNotice ? (
        <section className="surface-card section-card" style={{ padding: '18px 24px' }}>
          <strong>{actionErrorNotice.title}</strong>
          <p className="subtle-copy" style={{ marginTop: 8 }}>
            {actionErrorNotice.message}
          </p>
        </section>
      ) : null}

      {sessionSaved ? (
        <section className="surface-card section-card" style={{ padding: '18px 24px' }}>
          <strong>{locale === 'zh-CN' ? '会话档案已保存。' : 'Session profile saved.'}</strong>
          <p className="subtle-copy" style={{ marginTop: 8 }}>
            {locale === 'zh-CN'
              ? '你刚才修改的名称、用户名、浏览器内核和备注已经写入。若你改的是浏览器内核，需要重新点击“重新打开并登录”或在任务页重新打开会话，新的浏览器窗口才会按最新设置生效。'
              : 'Your updated name, username, browser engine, and notes have been saved. If you changed the browser engine, reopen the session window so the new browser choice takes effect.'}
          </p>
        </section>
      ) : null}

      <section className="two-column">
        <section className="surface-card section-card">
          <div className="section-header">
            <div>
              <h2>{sessionCopy.addTitle}</h2>
              <p className="subtle-copy">{sessionCopy.addDescription}</p>
            </div>
          </div>
          <form action={createSessionProfileAction} className="form-grid">
            <div className="field">
              <label htmlFor="name">{sessionCopy.fields.name}</label>
              <input id="name" name="name" placeholder={sessionCopy.placeholders.name} required />
            </div>
            <div className="field">
              <label htmlFor="platformUsername">{sessionCopy.fields.platformUsername}</label>
              <input
                id="platformUsername"
                name="platformUsername"
                placeholder={sessionCopy.placeholders.username}
              />
            </div>
            <div className="field">
              <label htmlFor="browserEngine">{sessionCopy.fields.browserEngine}</label>
              <select id="browserEngine" name="browserEngine" defaultValue="chromium">
                <option value="chromium">{sessionCopy.options.chromium}</option>
                <option value="chrome">{sessionCopy.options.chrome}</option>
                <option value="msedge">{sessionCopy.options.msedge}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="notes">{sessionCopy.fields.notes}</label>
              <textarea id="notes" name="notes" placeholder={sessionCopy.placeholders.notes} />
            </div>
            <div className="action-row">
              <PendingSubmitButton className="primary-button" pendingLabel={actionPendingLabel}>
                {sessionCopy.save}
              </PendingSubmitButton>
            </div>
          </form>
        </section>

        <section className="surface-card section-card">
          <div className="section-header">
            <div>
              <h2>{sessionCopy.listTitle}</h2>
              <p className="subtle-copy">{sessionCopy.listDescription}</p>
            </div>
          </div>
          <div className="stack-list">
            {sessions.length === 0 ? (
              <div className="empty-state">
                <p>{sessionCopy.empty}</p>
              </div>
            ) : (
              sessions.map((session) => (
                <div key={session.id} className="stack-item">
                  <div className="section-header">
                    <div>
                      <strong>{localizeSessionName(session.name, locale)}</strong>
                      <p className="subtle-copy">
                        @{session.platformUsername ?? sessionCopy.unknownUser} · {getBrowserEngineLabel(session.browserEngine, sessionCopy)}
                      </p>
                    </div>
                    <form action={setActiveSessionProfileAction}>
                      <input type="hidden" name="sessionId" value={session.id} />
                      <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                        {session.isActive ? common.active : common.makeActive}
                      </PendingSubmitButton>
                    </form>
                  </div>
                  <p className="subtle-copy">{localizeSessionNote(session.notes, locale) || common.noNotes}</p>
                  <div className="inline-meta">
                    <span className="tag">
                      {common.profileDir}: {session.profileDirName}
                    </span>
                    <span className="tag">
                      {sessionCopy.loginState}: {getStatusLabel(session.loginState, locale)}
                    </span>
                    <span className="tag">
                      {sessionCopy.loginStateDetail}: {session.loginStateDetail ? getStatusLabel(session.loginStateDetail, locale) : sessionCopy.unknownDetail}
                    </span>
                    <span className="tag">
                      {common.updatedAt}: {new Date(session.updatedAt).toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US')}
                    </span>
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <p className="subtle-copy">
                      {localizeSessionMessage(session.loginStateMessage, locale) || (locale === 'zh-CN' ? '尚未检测到登录有效性。' : 'Login validity has not been checked yet.')}
                    </p>
                    <p className="subtle-copy">
                      {sessionCopy.recommendation}: {session.loginState === 'ready' ? sessionCopy.recommendReuse : sessionCopy.recommendCheckAgain}
                    </p>
                    <p className="subtle-copy">
                      {sessionCopy.lastCheck}: {session.loginStateCheckedAt ? new Date(session.loginStateCheckedAt).toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US') : '—'}
                    </p>
                  </div>
                  <div className="action-row" style={{ marginTop: 12 }}>
                    <form action={launchSessionBrowserAction}>
                      <input type="hidden" name="sessionId" value={session.id} />
                      <input type="hidden" name="keywordText" value="" />
                      <PendingSubmitButton className="primary-button" pendingLabel={actionPendingLabel}>
                        {session.loginState !== 'ready' ? sessionCopy.relogin : sessionCopy.openLogin}
                      </PendingSubmitButton>
                    </form>
                    <form action={refreshSessionLoginStateAction}>
                      <input type="hidden" name="sessionId" value={session.id} />
                      <input type="hidden" name="keywordText" value="" />
                      <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                        {sessionCopy.refreshStatus}
                      </PendingSubmitButton>
                    </form>
                  </div>
                  <details style={{ marginTop: 14 }}>
                    <summary>{locale === 'zh-CN' ? '编辑与管理' : 'Edit and manage'}</summary>
                    <form action={updateSessionProfileAction} className="form-grid" style={{ marginTop: 12 }}>
                      <input type="hidden" name="sessionId" value={session.id} />
                      <div className="field">
                        <label htmlFor={`session-name-${session.id}`}>{sessionCopy.fields.name}</label>
                        <input
                          id={`session-name-${session.id}`}
                          name="name"
                          defaultValue={localizeSessionName(session.name, locale)}
                          required
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`session-username-${session.id}`}>{sessionCopy.fields.platformUsername}</label>
                        <input
                          id={`session-username-${session.id}`}
                          name="platformUsername"
                          defaultValue={session.platformUsername ?? ''}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`session-browser-${session.id}`}>{sessionCopy.fields.browserEngine}</label>
                        <select
                          id={`session-browser-${session.id}`}
                          name="browserEngine"
                          defaultValue={session.browserEngine}
                        >
                          <option value="chromium">{sessionCopy.options.chromium}</option>
                          <option value="chrome">{sessionCopy.options.chrome}</option>
                          <option value="msedge">{sessionCopy.options.msedge}</option>
                        </select>
                        <p className="subtle-copy" style={{ marginTop: 8 }}>
                          {locale === 'zh-CN'
                            ? '这里改的是“下次重新打开会话窗口时要使用的浏览器”。已经打开的旧窗口不会自动切换。'
                            : 'This controls which browser is used the next time the session window is reopened. Existing open windows are not switched automatically.'}
                        </p>
                      </div>
                      <div className="field">
                        <label htmlFor={`session-notes-${session.id}`}>{sessionCopy.fields.notes}</label>
                        <textarea
                          id={`session-notes-${session.id}`}
                          name="notes"
                          defaultValue={localizeSessionNote(session.notes, locale)}
                        />
                      </div>
                      <div className="action-row">
                        <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                          {locale === 'zh-CN' ? '保存修改' : 'Save changes'}
                        </PendingSubmitButton>
                      </div>
                    </form>
                    <form action={hideSessionProfileAction} className="action-row" style={{ marginTop: 8 }}>
                      <input type="hidden" name="sessionId" value={session.id} />
                      <PendingSubmitButton className="secondary-button" pendingLabel={actionPendingLabel}>
                        {locale === 'zh-CN' ? '删除并隐藏此档案' : 'Hide this profile'}
                      </PendingSubmitButton>
                    </form>
                  </details>
                </div>
              ))
            )}
          </div>
        </section>
      </section>
    </div>
  )
}
