import Link from "next/link"

export type CheckoutUnavailableViewProps = {
  safeMessage: string
  resetControl: React.ReactNode
}

export default function CheckoutUnavailableView({ safeMessage, resetControl }: CheckoutUnavailableViewProps) {
  return <section className="notice">
    <h1>Checkout unavailable</h1>
    <p role="alert">{safeMessage}</p>
    <a className="button" href="/checkout">Try loading checkout again</a>
    {resetControl}
    <p><Link href="/cart">Back to cart</Link></p>
  </section>
}
