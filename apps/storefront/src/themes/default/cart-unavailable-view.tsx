import Link from "next/link"

export type CartUnavailableViewProps = {
  safeMessage: string
  resetControl: React.ReactNode
}

export default function CartUnavailableView({ safeMessage, resetControl }: CartUnavailableViewProps) {
  return <section className="notice">
    <h1>Cart unavailable</h1>
    <p role="alert">{safeMessage}</p>
    <a className="button" href="/cart">Try loading cart again</a>
    {resetControl}
    <p><Link href="/store">Continue browsing</Link></p>
  </section>
}
