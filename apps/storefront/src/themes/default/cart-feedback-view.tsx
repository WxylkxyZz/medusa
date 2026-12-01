"use client"

import type { MutationResult } from "./public-model-contract"

export type CartFeedbackViewProps = {
  pending: boolean
  result: MutationResult | null
}

export function CartFeedbackView({ pending, result }: CartFeedbackViewProps) {
  return <div aria-live="polite" aria-atomic="true" className="cart-feedback">
    {pending ? <p role="status">Updating cart…</p> : result && <p role={result.ok ? "status" : "alert"}>{result.message}</p>}
    {!pending && result?.uncertain && <p><a href="/cart">Reload cart before making another change</a></p>}
  </div>
}
