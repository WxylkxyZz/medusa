import Link from "next/link"

export default function CheckoutEmptyCartView() {
  return <section className="notice">
    <h1>Your cart is empty</h1>
    <p>Choose an available product option before continuing to checkout.</p>
    <p><Link className="button" href="/store">Browse products</Link></p>
    <p><Link href="/cart">Back to cart</Link></p>
  </section>
}
