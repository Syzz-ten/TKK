'use client'

export default function ErrorBoundary({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <div className="page-stack">
      <section className="surface-card section-card">
        <strong>Something went wrong.</strong>
        <p className="subtle-copy">
          The page could not finish loading. Try again, and refresh the app if the problem persists.
        </p>
        <div className="action-row" style={{ marginTop: 12 }}>
          <button type="button" className="secondary-button" onClick={() => reset()}>
            Try again
          </button>
        </div>
      </section>
    </div>
  )
}
