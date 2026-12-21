import Link from "next/link"
import { formatPrice } from "@/lib/catalog"
import type { CheckoutOrder } from "./public-model-contract"

export type OrderConfirmationViewProps = {
  order: CheckoutOrder
}

export default function OrderConfirmationView({ order }: OrderConfirmationViewProps) {
  return <div className="order-confirmation">
    <header className="catalog-heading">
      <p className="eyebrow">Order confirmation</p>
      <h1>Order confirmed</h1>
      <p>Order number <strong>#{order.displayId}</strong></p>
    </header>
    <section className="checkout-section" aria-labelledby="order-items-heading">
      <h2 id="order-items-heading">Items</h2>
      <ul className="checkout-lines" aria-label="Order items">
        {order.lines.map((line, index) => <li key={`${line.title}-${index}`}>
          <div className="checkout-line-info">
            <strong>{line.title}</strong>
            {line.variantTitle && <span className="muted"> · {line.variantTitle}</span>}
            <br /><span>Quantity: {line.quantity}</span>
          </div>
          <strong className="checkout-line-total">{formatPrice(line.total)}</strong>
        </li>)}
      </ul>
    </section>
    <section className="checkout-section" aria-labelledby="order-shipping-heading">
      <h2 id="order-shipping-heading">Shipping method</h2>
      {order.shippingMethods.length > 0 ? <ul className="order-shipping-methods">
        {order.shippingMethods.map((method, index) => <li key={`${method.name ?? "shipping"}-${index}`}>
          <strong>{method.name ?? "Shipping method"}</strong> · {formatPrice(method.amount)}
          {method.isTaxInclusive === true ? " (tax inclusive)" : method.isTaxInclusive === false ? " (before tax)" : ""}
        </li>)}
      </ul> : <p>No shipping method was reported for this order.</p>}
    </section>
    <aside className="checkout-section checkout-summary" aria-labelledby="order-totals-heading">
      <h2 id="order-totals-heading">Order totals ({order.currencyCode.toUpperCase()})</h2>
      <dl className="checkout-totals order-totals">
        <dt>Item subtotal</dt><dd>{formatPrice(order.itemSubtotal)}</dd>
        <dt>Shipping</dt><dd>{formatPrice(order.shippingTotal)}</dd>
        <dt>Tax</dt><dd>{formatPrice(order.taxTotal)}</dd>
        <dt>Discount</dt><dd>{formatPrice(order.discountTotal)}</dd>
        <dt>Order total</dt><dd className="price">{formatPrice(order.total)}</dd>
      </dl>
      <p className="muted small">If payment is still due, we’ll email payment instructions separately.</p>
    </aside>
    <p><Link className="button" href="/store">Continue shopping</Link></p>
  </div>
}
