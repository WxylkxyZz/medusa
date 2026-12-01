import Link from "next/link"

export function NotPublished({ policy }: { policy: string }) {
  return (
    <section className="notice policy-notice" role="status">
      <h2>{policy} policy not published</h2>
      <p>No {policy.toLowerCase()} policy has been published for this store yet. Please contact the store operator before ordering.</p>
    </section>
  )
}

export function PolicyShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="policy-page" aria-labelledby="policy-title">
      <header className="policy-heading">
        <p className="eyebrow">Store policy</p>
        <h1 id="policy-title">{title}</h1>
      </header>
      <div className="policy-content">
        {children}
      </div>
      <p className="policy-actions"><Link className="policy-back-link" href="/store">Back to products</Link></p>
    </section>
  )
}
