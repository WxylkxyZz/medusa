"use client"

import Link from "next/link"
import { formatPrice, productHref } from "@/lib/catalog"
import ProductImage from "@/components/product-image"
import { CartFeedbackView } from "./cart-feedback-view"
import type { Cart, MutationResult } from "./public-model-contract"

export type CartViewProps = {
  cart: Cart | null
  pending: boolean
  result: MutationResult | null
  disabled: boolean | undefined
  maxQuantity: number
  onUpdate: (lineId: string, quantity: number) => void
  onRemove: (lineId: string) => void
}

export default function CartView({ cart, pending, result, disabled, maxQuantity, onUpdate, onRemove }: CartViewProps) {
  if (!cart?.lines.length) return <section className="cart-empty notice" aria-labelledby="cart-empty-heading">
    <CartFeedbackView pending={pending} result={result} />
    <div className="cart-empty-content">
      <p className="eyebrow">Your selection</p>
      <h2 id="cart-empty-heading">Your cart is empty</h2>
      <p>Choose an available product option to start shopping.</p>
      <Link className="button" href="/store">Browse products</Link>
    </div>
  </section>
  return <div className="cart-view">
    <CartFeedbackView pending={pending} result={result} />
    <div className="cart-layout">
      <div className="cart-items">
        <ul className="cart-lines" aria-label="Cart items" aria-busy={pending}>
          {cart.lines.map((line) => <li className="cart-line" key={line.id}>
            <div className="cart-line-media"><ProductImage src={line.thumbnail ?? undefined} alt={line.title} /></div>
            <div className="cart-line-content">
              <div className="cart-line-heading">
                <div>
                  <h2 className="cart-line-title">{line.handle ? <Link href={productHref(line.handle)}>{line.title}</Link> : line.title}</h2>
                  {line.variantTitle && <p className="cart-line-variant muted">{line.variantTitle}</p>}
                </div>
                <p className="cart-line-total price"><span>Estimated line total:</span> {formatPrice(line.total)}</p>
              </div>
              <div className="cart-line-details">
                <p>Unit price: {formatPrice(line.unitPrice)}{line.taxInclusive === true ? " (tax inclusive)" : line.taxInclusive === false ? " (before tax)" : ""}</p>
                <p>Line subtotal: {formatPrice(line.subtotal)}</p>
              </div>
              <div className="cart-controls">
                <form onSubmit={(event) => {
                  event.preventDefault()
                  const form = new FormData(event.currentTarget)
                  onUpdate(line.id, Number(form.get("quantity")))
                }}>
                  <label htmlFor={`qty-${line.id}`}>Quantity<span className="sr-only"> for {line.title} {line.variantTitle}</span></label>
                  <input key={`${line.id}-${line.quantity}`} id={`qty-${line.id}`} name="quantity" type="number" min={1} max={maxQuantity} step={1} required defaultValue={line.quantity} disabled={disabled} />
                  <button type="submit" disabled={disabled}>Update<span className="sr-only"> quantity for {line.title} {line.variantTitle}</span></button>
                </form>
                <button className="cart-remove" type="button" disabled={disabled} onClick={() => onRemove(line.id)}>Remove<span className="sr-only"> {line.title} {line.variantTitle}</span></button>
              </div>
            </div>
          </li>)}
        </ul>
      </div>
      <aside className="cart-summary notice" aria-labelledby="cart-totals">
        <p className="eyebrow">Order summary</p>
        <h2 id="cart-totals">Estimated totals ({cart.currencyCode.toUpperCase()})</h2>
        <dl>
          <dt>Items subtotal (before tax)</dt><dd>{formatPrice(cart.itemSubtotal)}</dd>
          {cart.discountTotal && <><dt>Discounts reported by store</dt><dd>{formatPrice(cart.discountTotal)}</dd></>}
          {cart.taxTotal && <><dt>Estimated tax</dt><dd>{formatPrice(cart.taxTotal)}</dd></>}
          <dt>Estimated total reported by store</dt><dd className="price">{formatPrice(cart.total)}</dd>
        </dl>
        <p className="muted small">These are Medusa’s current cart estimates, not a final purchase quote. The items subtotal excludes shipping; a shipping method is only chosen at checkout, and no free shipping is promised. Tax and availability may change. Checkout and payment are not available.</p>
      </aside>
    </div>
    <div className="cart-actions">
      <Link href="/checkout" className="button">Continue to checkout</Link>
      <Link href="/store" className="cart-secondary-link">Continue shopping</Link>
    </div>
  </div>
}
