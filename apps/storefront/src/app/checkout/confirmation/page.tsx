import type { Metadata } from "next"
import { notFound } from "next/navigation"
import StoreLayout from "../../store/layout"
import { CheckoutError, checkoutErrorMessage } from "@/lib/checkout"
import { getOrderConfirmationService, safeCheckoutError } from "@/lib/checkout-server"
import { OrderConfirmationUnavailableView, OrderConfirmationView } from "@/themes/default"

export const dynamic = "force-dynamic"
export const metadata: Metadata = {
  title: "Order confirmation | B2C Store",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function OrderConfirmationPage() {
  let state
  try {
    state = await (await getOrderConfirmationService()).read()
  } catch (error) {
    const safe = safeCheckoutError(error)
    return <StoreLayout><OrderConfirmationUnavailableView safeMessage={checkoutErrorMessage(safe)} /></StoreLayout>
  }
  if (state.status === "missing") notFound()
  if (state.status === "unavailable") {
    return <StoreLayout><OrderConfirmationUnavailableView safeMessage={checkoutErrorMessage(new CheckoutError(state.issue))} /></StoreLayout>
  }
  return <StoreLayout><OrderConfirmationView order={state.order} /></StoreLayout>
}
