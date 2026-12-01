import Link from "next/link"

export default function GlobalNotFoundView() {
  return (
    <section className="notice">
      <h1>Page not found</h1>
      <p>The page you requested does not exist.</p>
      <Link className="button" href="/store">Browse products</Link>
      <Link href="/">Back to home</Link>
    </section>
  )
}
