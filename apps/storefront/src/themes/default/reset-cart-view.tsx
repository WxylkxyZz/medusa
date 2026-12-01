"use client"

import { CartFeedbackView } from "./cart-feedback-view"
import type { MutationResult } from "./public-model-contract"

export type ResetCartViewProps = {
  pending: boolean
  result: MutationResult | null
  onReset: () => void
}

export function ResetCartView({ pending, result, onReset }: ResetCartViewProps) {
  return <div className="reset-cart">
    <p>Reset only forgets this browser’s saved cart. It does not delete the original cart or any orders. Items will not be transferred.</p>
    <button className="button" disabled={pending || result?.uncertain} onClick={onReset}>Reset saved cart</button>
    <CartFeedbackView pending={pending} result={result} />
  </div>
}
