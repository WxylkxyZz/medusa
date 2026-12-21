import Link from "next/link"

export type OrderConfirmationUnavailableViewProps = {
  safeMessage: string
}

export default function OrderConfirmationUnavailableView({ safeMessage }: OrderConfirmationUnavailableViewProps) {
  return <section className="notice">
    <h1>Order confirmation unavailable</h1>
    <p role="alert">{safeMessage}</p>
    <a className="button" href="/checkout/confirmation">Try loading your confirmation again</a>
    <p><Link href="/store">Continue shopping</Link></p>
  </section>
}
