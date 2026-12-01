"use client"

import Link from "next/link"
import { availability, formatPrice } from "@/lib/catalog"
import type { FormEvent } from "react"
import type { MutationResult, ProductOption, Variant } from "./public-model-contract"
import { CartFeedbackView } from "./cart-feedback-view"

export type VariantPickerViewProps = {
  options: ProductOption[]
  variants: Variant[]
  matches: Variant[]
  selection: Record<string, string>
  explicitVariant: string
  variant: Variant | undefined
  complete: boolean
  purchaseAllowed: boolean
  pending: boolean
  result: MutationResult | null
  onOptionChange: (optionId: string, value: string) => void
  onVariantChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

export function VariantPickerView({ options, variants, matches, selection, explicitVariant, variant,
  complete, purchaseAllowed, pending, result, onOptionChange, onVariantChange, onSubmit }: VariantPickerViewProps) {
  if (!variants.length) return <p role="status">No variants available for this product.</p>

  return (
    <section className="variant-picker" aria-labelledby="variants-heading">
      <h2 id="variants-heading">Choose options</h2>
      <fieldset disabled={pending} className="cart-fields">
      <legend className="sr-only">Product options</legend>
      {options.map((option) => (
        <div className="option-field" key={option.id}>
          <label htmlFor={`option-${option.id}`}>{option.title}</label>
          <select id={`option-${option.id}`} value={selection[option.id] ?? ""} onChange={(event) => onOptionChange(option.id, event.target.value)}>
            <option value="">Select {option.title.toLowerCase()}</option>
            {option.values.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
      ))}
      {matches.length > 1 && (
        <div className="option-field">
          <label htmlFor="variant">Variant</label>
          <select id="variant" value={explicitVariant} onChange={(event) => onVariantChange(event.target.value)}>
            <option value="">Select a variant</option>
            {matches.map((entry, index) => <option key={entry.id} value={entry.id}>
              {entry.title}{entry.sku ? ` — ${entry.sku}` : ` (${index + 1})`}
            </option>)}
          </select>
        </div>
      )}
      <div className="variant-status" aria-live="polite" aria-atomic="true">
        {!complete ? <p>Select all options to see price and availability.</p> :
          !matches.length ? <p>This option combination is not available.</p> :
          !variant ? <p>Select a variant to see price and availability.</p> : <>
            <p className="price">{formatPrice(variant.price)}</p>
            <p>{availability(variant)}</p>
            <p className="muted">Variant: {variant.title}</p>
            {variant.sku && <p className="muted">SKU: {variant.sku}</p>}
          </>}
      </div>
      </fieldset>
      <form onSubmit={onSubmit}>
        <button className="button" type="submit" disabled={pending || result?.uncertain || !complete || !purchaseAllowed}>
          {pending ? "Adding…" : "Add to cart"}
        </button>
      </form>
      <CartFeedbackView pending={pending} result={result} />
      <p><Link href="/cart">View cart</Link></p>
      <p className="muted small">Availability may change. Checkout and payment are not available yet.</p>
      <noscript><p>Enable JavaScript to choose product options and view variant availability.</p></noscript>
    </section>
  )
}

export default VariantPickerView
