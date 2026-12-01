import type { Metadata } from "next"
import CheckoutForm from "@/components/checkout-form"
import { ResetCart } from "@/components/cart-contents"
import StoreLayout from "../store/layout"
import { CheckoutError, checkoutErrorMessage } from "@/lib/checkout"
import { getCheckoutService, safeCheckoutError } from "@/lib/checkout-server"
import { CheckoutIssueView, CheckoutNoActiveCartView, CheckoutEmptyCartView, CheckoutPageHeaderView, CheckoutUnavailableView } from "@/themes/default"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Checkout foundation | B2C Store", robots: { index: false, follow: false } }

export default async function CheckoutPage() {
  let state
  try { state = await (await getCheckoutService()).read() } catch (error) {
    const safe = safeCheckoutError(error)
    return <StoreLayout><CheckoutUnavailableView safeMessage={checkoutErrorMessage(safe)} resetControl={<ResetCart />} /></StoreLayout>
  }
  if (state.issue) return <StoreLayout><CheckoutIssueView safeMessage={checkoutErrorMessage(new CheckoutError(state.issue))} resetControl={<ResetCart />} /></StoreLayout>
  if (!state.cart) return <StoreLayout><CheckoutNoActiveCartView /></StoreLayout>
  const cart = state.cart
  if (!cart.lines.length) return <StoreLayout><CheckoutEmptyCartView /></StoreLayout>
  return <StoreLayout>
    <CheckoutPageHeaderView />
    <CheckoutForm state={{ ...state, cart }} />
  </StoreLayout>
}
