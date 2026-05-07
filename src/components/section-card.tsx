import type { ReactNode } from 'react'

export function SectionCard({
  title,
  description,
  action,
  children,
}: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="surface-card section-card">
      <div className="section-header">
        <div>
          <h2>{title}</h2>
          {description ? <p className="subtle-copy">{description}</p> : null}
        </div>
        {action ? <div>{action}</div> : null}
      </div>
      {children}
    </section>
  )
}
