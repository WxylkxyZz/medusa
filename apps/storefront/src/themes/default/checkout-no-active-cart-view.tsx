import Link from "next/link"

export default function CheckoutNoActiveCartView() {
  return <section className="notice">
    <h1>No active cart</h1>
    <p>Start with an available product before opening checkout.</p>
    <p><Link className="button" href="/store">Browse products</Link></p>
    <p><Link href="/cart">Back to cart</Link></p>
  </section>
}
