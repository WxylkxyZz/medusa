import Link from "next/link"

export type CartIssueViewProps = {
  safeMessage: string
  resetControl: React.ReactNode
}

export default function CartIssueView({ safeMessage, resetControl }: CartIssueViewProps) {
  return <section className="notice">
    <h2>Saved cart needs attention</h2>
    <p role="alert">{safeMessage}</p>
    {resetControl}
    <p><Link href="/store">Back to products</Link></p>
  </section>
}
