export type CatalogNoticeViewProps = {
  title: string
  message: string
  retryHref: string
}

export default function CatalogNoticeView({ title, message, retryHref }: CatalogNoticeViewProps) {
  return (
    <section className="notice" role="status" aria-labelledby="notice-title">
      <h1 id="notice-title">{title}</h1>
      <p>{message}</p>
      {/* A full request retries even when the current route is in the client router cache. */}
      <a className="button" href={retryHref}>Try again</a>
    </section>
  )
}
