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

      <section className="accounts-workbench">
        <section className="surface-card section-card accounts-library-card">
          <div className="section-header">
            <div>
              <h2>{accountCopy.listTitle}</h2>
              <p className="subtle-copy">{accountCopy.listDescription}</p>
            </div>
          </div>
          <div className="stack-list">
            {accounts.length === 0 ? (
              <div className="empty-state accounts-empty-state">
                <strong>{accountCopy.empty}</strong>
                <p className="subtle-copy">
                  {locale === 'zh-CN'
                    ? '建议先加入需要长期观察的 TikTok handle：竞品、素材来源、疑似高频复用账号或需要人工复核的创作者。加入后这里会成为监控账号库，而不是临时表单。'
                    : 'Add TikTok handles that deserve long-term monitoring: competitors, source accounts, high-reuse material accounts, or creators that need repeated review.'}
                </p>
                <p className="subtle-copy">
                  {locale === 'zh-CN'
                    ? '未来方向：素材图谱 / JSON / 三元组管理。'
                    : 'Future direction: material graph / JSON / triple management.'}
                </p>
              </div>
            ) : (
              accounts.map((account) => (
                <div key={account.id} className="stack-item accounts-library-item">
                  <div>
                    <strong>@{account.handle}</strong>
                    <p className="subtle-copy">{account.displayName ?? accountCopy.noDisplayName}</p>
                    <p className="subtle-copy">{account.notes ?? common.noNotes}</p>
                  </div>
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
        <section className="surface-card section-card accounts-form-card">
          <details>
            <summary>{accountCopy.addTitle}</summary>
            <p className="subtle-copy" style={{ marginTop: 10 }}>{accountCopy.addDescription}</p>
            <form action={createMonitoredAccountAction} className="form-grid" style={{ marginTop: 16 }}>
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
          </details>
          <div className="compact-empty-state accounts-future-note">
            <strong>{locale === 'zh-CN' ? '后续资料层' : 'Future material layer'}</strong>
            <p className="subtle-copy">
              {locale === 'zh-CN'
                ? '素材图谱 / JSON / 三元组管理只是后续方向，本轮不实现图谱或新数据结构。'
                : 'Material graph / JSON / triple management remains a future direction; this round does not add graph features or schema.'}
            </p>
          </div>
        </section>
      </section>
    </div>
  )
}
