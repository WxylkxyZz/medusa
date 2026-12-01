import Link from "next/link"

export type CheckoutIssueViewProps = {
  safeMessage: string
  resetControl: React.ReactNode
}

export default function CheckoutIssueView({ safeMessage, resetControl }: CheckoutIssueViewProps) {
  return <section className="notice">
    <h1>Saved cart needs attention</h1>
    <p role="alert">{safeMessage}</p>
    {resetControl}
    <p><Link href="/cart">Back to cart</Link></p>
  </section>
}
