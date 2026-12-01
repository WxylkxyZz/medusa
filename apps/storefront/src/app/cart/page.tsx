import type { Metadata } from "next"
import CartContents, { ResetCart } from "@/components/cart-contents"
import StoreLayout from "../store/layout"
import { CartError, cartErrorMessage } from "@/lib/cart"
import { getCartService, safeCartError } from "@/lib/cart-server"
import { CartIssueView, CartPageHeaderView, CartUnavailableView } from "@/themes/default"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Your cart | B2C Store", robots: { index: false, follow: false } }
export default async function CartPage() {
  let state
  try { state = await (await getCartService()).read() } catch (error) {
    return <StoreLayout><CartUnavailableView safeMessage={cartErrorMessage(safeCartError(error))} resetControl={<ResetCart />} /></StoreLayout>
  }
  return <StoreLayout>
    <CartPageHeaderView />
    {state.issue ? <CartIssueView safeMessage={cartErrorMessage(new CartError(state.issue))} resetControl={<ResetCart />} /> : <CartContents cart={state.cart} />}
  </StoreLayout>
}
