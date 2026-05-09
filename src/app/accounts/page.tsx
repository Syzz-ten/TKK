import { createMonitoredAccountAction } from '@/lib/actions'
import { PendingSubmitButton } from '@/components/pending-submit-button'
import { getDictionary } from '@/lib/i18n'
import { getCurrentLocale } from '@/lib/i18n.server'
import { listMonitoredAccounts } from '@/lib/repository'
import { StatusPill } from '@/components/status-pill'

export const dynamic = 'force-dynamic'

function normalizeQueryValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] ?? ''
  }

  return value ?? ''
}

function getAccountsActionErrorNotice(code: string, locale: 'zh-CN' | 'en') {
  if (code !== 'missing_account_handle') {
    return null
  }

  return locale === 'zh-CN'
    ? {
        title: '账号 handle 不能为空。',
        message: '请输入要监控的 TikTok 账号 handle 后再保存。',
      }
    : {
        title: 'Account handle is required.',
        message: 'Enter the TikTok account handle before saving.',
      }
}

export default async function AccountsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  const locale = await getCurrentLocale()
  const copy = getDictionary(locale)
  const common = copy.common
  const accountCopy = copy.accounts
  const actionPendingLabel = locale === 'zh-CN' ? '处理中...' : 'Working...'
  const resolvedSearchParams = (await searchParams) ?? {}
  const actionError = normalizeQueryValue(resolvedSearchParams.actionError)
  const actionErrorNotice = getAccountsActionErrorNotice(actionError, locale)
  const accounts = listMonitoredAccounts()

  return (
    <div className="page-stack">
      <section className="page-hero">
        <div>
          <p className="eyebrow">{accountCopy.eyebrow}</p>
          <h1>{accountCopy.title}</h1>
          <p className="subtle-copy">{accountCopy.description}</p>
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

      <section className="two-column">
        <section className="surface-card section-card">
          <div className="section-header">
            <div>
              <h2>{accountCopy.addTitle}</h2>
              <p className="subtle-copy">{accountCopy.addDescription}</p>
            </div>
          </div>
          <form action={createMonitoredAccountAction} className="form-grid">
            <div className="field">
              <label htmlFor="handle">{accountCopy.fields.handle}</label>
              <input id="handle" name="handle" placeholder={accountCopy.placeholders.handle} required />
            </div>
            <div className="field">
              <label htmlFor="displayName">{accountCopy.fields.displayName}</label>
              <input id="displayName" name="displayName" placeholder={accountCopy.placeholders.displayName} />
            </div>
            <div className="field">
              <label htmlFor="notes">{accountCopy.fields.notes}</label>
              <textarea id="notes" name="notes" placeholder={accountCopy.placeholders.notes} />
            </div>
            <div className="action-row">
              <PendingSubmitButton className="primary-button" pendingLabel={actionPendingLabel}>
                {accountCopy.save}
              </PendingSubmitButton>
            </div>
          </form>
        </section>
        <section className="surface-card section-card">
          <div className="section-header">
            <div>
              <h2>{accountCopy.listTitle}</h2>
              <p className="subtle-copy">{accountCopy.listDescription}</p>
            </div>
          </div>
          <div className="stack-list">
            {accounts.length === 0 ? (
              <div className="empty-state">
                <p>{accountCopy.empty}</p>
              </div>
            ) : (
              accounts.map((account) => (
                <div key={account.id} className="stack-item">
                  <strong>@{account.handle}</strong>
                  <p className="subtle-copy">{account.displayName ?? accountCopy.noDisplayName}</p>
                  <p className="subtle-copy">{account.notes ?? common.noNotes}</p>
                  <div className="inline-meta">
                    <StatusPill value={account.monitoringStatus} locale={locale} />
                    <span className="tag">
                      {common.addedAt}: {new Date(account.createdAt).toLocaleDateString(locale === 'zh-CN' ? 'zh-CN' : 'en-US')}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </section>
    </div>
  )
}
