"use client"

import Link from "next/link"
import { formatPrice } from "@/lib/catalog"
import ProductImage from "@/components/product-image"
import type {
  AddressInput,
  CheckoutCart,
  CheckoutState,
  MutationResult,
} from "./public-model-contract"

type AddressKey = keyof AddressInput

export type CheckoutViewProps = {
  state: CheckoutState & { cart: CheckoutCart }
  address: AddressInput
  email: string
  sameBilling: boolean
  selectedOptionId: string
  selectedProviderId: string
  pending: boolean
  placing: boolean
  result: MutationResult | null
  orderResult: MutationResult | null
  disabled: boolean
  onAddressChange: (name: AddressKey, value: string) => void
  onEmailChange: (value: string) => void
  onSameBillingChange: (value: boolean) => void
  onSaveAddress: (event: React.FormEvent<HTMLFormElement>) => void
  onSelectShipping: (optionId: string) => void
  onSelectPayment: (providerId: string) => void
  onPlaceOrder: (event: React.FormEvent<HTMLFormElement>) => void
}

function CheckoutFeedback({ pending, placing, result }: Pick<CheckoutViewProps, "pending" | "placing" | "result">) {
  return <div className="cart-feedback" aria-live="polite" aria-atomic="true">
    {pending ? <p role="status">{placing ? "Placing your order…" : "Updating checkout…"}</p>
      : result && <p role={result.ok ? "status" : "alert"}>{result.message}</p>}
    {!pending && result?.uncertain && <p><Link href="/checkout">Refresh checkout before making another change</Link></p>}
  </div>
}

function CheckoutField({ label, name, type = "text", value, onChange, required = false, maxLength, autoComplete }: {
  label: string
  name: string
  type?: React.HTMLInputTypeAttribute
  value: string
  onChange: (value: string) => void
  required?: boolean
  maxLength: number
  autoComplete: string
}) {
  return <label className="checkout-field">
    <span>{label}{required ? " *" : ""}</span>
    <input type={type} name={name} value={value} onChange={(event) => onChange(event.currentTarget.value)} required={required} maxLength={maxLength} autoComplete={autoComplete} />
  </label>
}

function AddressSection({ address, email, sameBilling, disabled, onAddressChange, onEmailChange, onSameBillingChange, onSaveAddress }: Pick<CheckoutViewProps,
  "address" | "email" | "sameBilling" | "disabled" | "onAddressChange" | "onEmailChange" | "onSameBillingChange" | "onSaveAddress"
>) {
  const field = (name: AddressKey) => (value: string) => onAddressChange(name, value)
  return <section className="checkout-section checkout-address" aria-labelledby="shipping-address-heading" aria-busy={disabled}>
    <h2 id="shipping-address-heading">Shipping address</h2>
    <p className="muted small">Enter an email for order updates. Use the country code for the configured shopping region. Required fields are marked with an asterisk.</p>
    <form onSubmit={onSaveAddress} className="checkout-form">
      <fieldset className="checkout-fields" disabled={disabled}>
        <legend className="sr-only">Shipping address fields</legend>
        <div className="checkout-field-grid">
          <CheckoutField label="Email" name="email" type="email" value={email} onChange={onEmailChange} required maxLength={254} autoComplete="email" />
          <CheckoutField label="First name" name="firstName" value={address.firstName} onChange={field("firstName")} required maxLength={100} autoComplete="shipping given-name" />
          <CheckoutField label="Last name" name="lastName" value={address.lastName} onChange={field("lastName")} required maxLength={100} autoComplete="shipping family-name" />
          <CheckoutField label="Address line 1" name="address1" value={address.address1} onChange={field("address1")} required maxLength={200} autoComplete="shipping address-line1" />
          <CheckoutField label="Address line 2" name="address2" value={address.address2 ?? ""} onChange={field("address2")} maxLength={200} autoComplete="shipping address-line2" />
          <CheckoutField label="City" name="city" value={address.city} onChange={field("city")} required maxLength={100} autoComplete="shipping address-level2" />
          <CheckoutField label="Province / state" name="province" value={address.province ?? ""} onChange={field("province")} maxLength={100} autoComplete="shipping address-level1" />
          <CheckoutField label="Postal code" name="postalCode" value={address.postalCode} onChange={field("postalCode")} required maxLength={32} autoComplete="shipping postal-code" />
          <CheckoutField label="Country code" name="countryCode" value={address.countryCode} onChange={field("countryCode")} required maxLength={2} autoComplete="shipping country" />
          <CheckoutField label="Phone" name="phone" value={address.phone ?? ""} onChange={field("phone")} maxLength={40} autoComplete="shipping tel" />
          <CheckoutField label="Company" name="company" value={address.company ?? ""} onChange={field("company")} maxLength={100} autoComplete="shipping organization" />
        </div>
        <label className="checkbox-field"><input type="checkbox" checked={sameBilling} onChange={(event) => onSameBillingChange(event.currentTarget.checked)} /> <span>Use this address for billing</span></label>
        <button className="button" type="submit">Save address and load shipping</button>
      </fieldset>
    </form>
  </section>
}

function ShippingSection({ state, selectedOptionId, disabled, onSelectShipping }: Pick<CheckoutViewProps, "state" | "selectedOptionId" | "disabled" | "onSelectShipping">) {
  return <section className="checkout-section checkout-shipping" aria-labelledby="shipping-method-heading" aria-busy={disabled}>
    <h2 id="shipping-method-heading">Shipping method</h2>
    {state.shippingState === "address-required" && <p className="notice compact">Save a complete shipping address to load real shipping options.</p>}
    {state.shippingState === "configuration" && <p className="notice compact" role="alert">Shipping is not configured for this region. No free shipping or fallback option has been assumed.</p>}
    {state.shippingState === "backend" && <p className="notice compact" role="alert">Shipping options could not be loaded from the store. Please refresh checkout and try again.</p>}
    {state.shippingState === "none" && <p className="notice compact">No shipping options are currently available for this address. The store must configure a real option before checkout can proceed; no free shipping is being promised.</p>}
    {state.shippingState === "available" && <fieldset className="shipping-options" disabled={disabled}>
      <legend className="sr-only">Available shipping methods</legend>
      {state.shippingOptions.map((option) => <label className={`shipping-option${option.insufficientInventory ? " unavailable" : ""}`} key={option.id}>
        <input type="radio" name="shipping-option" value={option.id} checked={selectedOptionId === option.id} disabled={disabled || option.insufficientInventory} onChange={() => onSelectShipping(option.id)} />
        <span><strong>{option.name}</strong>{option.insufficientInventory ? <span className="muted"> (not available for current inventory)</span> : null}<br />
          <span>{formatPrice(option.amount)}{option.isTaxInclusive ? " (tax inclusive)" : " (before tax)"}</span>
        </span>
      </label>)}
    </fieldset>}
    {state.cart.shippingMethods.map((method) => <p className="muted small" key={method.optionId}>Current cart method{method.name ? `: ${method.name}` : ""} · {formatPrice(method.amount)}{method.isTaxInclusive ? " (tax inclusive)" : " (before tax)"}</p>)}
    {state.cart.shippingMethods.length > 0 && <p className="muted small">Selected method is reconciled from the current cart after each change.</p>}
  </section>
}

function PaymentSection({ state, selectedProviderId, disabled, placing, orderResult, onSelectPayment, onPlaceOrder }: Pick<CheckoutViewProps,
  "state" | "selectedProviderId" | "disabled" | "placing" | "orderResult" | "onSelectPayment" | "onPlaceOrder"
>) {
  const selectedProvider = state.paymentProviders.find((provider) => provider.id === selectedProviderId && provider.supported)
  return <section className="checkout-section checkout-payment" aria-labelledby="payment-heading" aria-busy={disabled}>
    <h2 id="payment-heading">Payment</h2>
    {state.paymentState === "not-ready" && <p className="notice compact">Save your email and shipping address, then choose a shipping method to load payment options.</p>}
    {state.paymentState === "configuration" && <p className="notice compact" role="alert">Payment is not configured for this store. Please contact the store operator.</p>}
    {state.paymentState === "backend" && <p className="notice compact" role="alert">Payment options could not be loaded from the store. Please refresh checkout and try again.</p>}
    {state.paymentState === "none" && <p className="notice compact">No payment methods are currently available for this store.</p>}
    {state.paymentState === "available" && <fieldset className="payment-options" disabled={disabled}>
      <legend className="sr-only">Available payment methods</legend>
      {state.paymentProviders.map((provider) => <label className={`payment-option${provider.supported ? "" : " unavailable"}`} key={provider.id}>
        <input type="radio" name="payment-provider" value={provider.id} checked={selectedProviderId === provider.id} disabled={disabled || !provider.supported} onChange={() => onSelectPayment(provider.id)} />
        <span><strong>{provider.label}</strong><br /><span className="muted">{provider.description}</span></span>
      </label>)}
    </fieldset>}
    {state.paymentState === "available" && selectedProvider && <form className="checkout-order-form" onSubmit={onPlaceOrder}>
      <button className="button" type="submit" disabled={disabled}>{placing ? "Placing order…" : "Place order"}</button>
    </form>}
    {orderResult && <div className="checkout-order-feedback" aria-live="polite" aria-atomic="true">
      <p role={orderResult.ok ? "status" : "alert"}>{orderResult.message}</p>
      {orderResult.uncertain && <p className="muted small">Your cart is still saved. Retrying reuses the same cart and will not create a duplicate order.</p>}
    </div>}
  </section>
}

function CartSummary({ cart }: { cart: CheckoutCart }) {
  return <aside className="checkout-section checkout-summary" aria-labelledby="checkout-totals-heading">
    <p className="eyebrow">Order summary</p>
    <h2 id="checkout-totals-heading">Current cart and estimated totals ({cart.currencyCode.toUpperCase()})</h2>
    <ul className="checkout-lines" aria-label="Current cart lines">
      {cart.lines.map((line) => <li key={line.id}>
        <div className="checkout-line-image"><ProductImage src={line.thumbnail ?? undefined} alt={line.title} /></div>
        <div className="checkout-line-info"><strong>{line.title}</strong>{line.variantTitle && <span className="muted"> · {line.variantTitle}</span>}<br /><span>Quantity: {line.quantity}</span></div>
        <strong className="checkout-line-total">{formatPrice(line.total)}</strong>
      </li>)}
    </ul>
    <dl className="checkout-totals">
      <dt>Items subtotal (before tax)</dt><dd>{formatPrice(cart.itemSubtotal)}</dd>
      {cart.discountTotal && <><dt>Discounts reported by store</dt><dd>{formatPrice(cart.discountTotal)}</dd></>}
      {cart.taxTotal && <><dt>Estimated tax</dt><dd>{formatPrice(cart.taxTotal)}</dd></>}
      {cart.shippingMethods.length === 0 ? <><dt>Shipping</dt><dd>Not selected</dd></> : cart.shippingTotal ? <><dt>Shipping reported by store</dt><dd>{formatPrice(cart.shippingTotal)}</dd></> : <><dt>Shipping</dt><dd>Not reported by store</dd></>}
      <dt>Estimated total reported by store</dt><dd className="price">{formatPrice(cart.total)}</dd>
    </dl>
    <p className="muted small">Amounts are Medusa’s current major-unit estimates. They are not a final purchase quote until you place the order.{cart.shippingMethods.length === 0 ? " No shipping method is selected; no free shipping is promised." : ""}</p>
  </aside>
}

export default function CheckoutView({
  state, address, email, sameBilling, selectedOptionId, selectedProviderId, pending, placing, result, orderResult, disabled,
  onAddressChange, onEmailChange, onSameBillingChange, onSaveAddress, onSelectShipping, onSelectPayment, onPlaceOrder,
}: CheckoutViewProps) {
  return <div className="checkout-layout">
    <div className="checkout-main" aria-busy={disabled}>
      <p className="breadcrumb"><Link href="/cart">Back to cart</Link></p>
      <CheckoutFeedback pending={pending} placing={placing} result={result} />
      <AddressSection address={address} email={email} sameBilling={sameBilling} disabled={disabled} onAddressChange={onAddressChange} onEmailChange={onEmailChange} onSameBillingChange={onSameBillingChange} onSaveAddress={onSaveAddress} />
      <ShippingSection state={state} selectedOptionId={selectedOptionId} disabled={disabled} onSelectShipping={onSelectShipping} />
      <PaymentSection state={state} selectedProviderId={selectedProviderId} disabled={disabled} placing={placing} orderResult={orderResult} onSelectPayment={onSelectPayment} onPlaceOrder={onPlaceOrder} />
    </div>
    <CartSummary cart={state.cart} />
  </div>
}
