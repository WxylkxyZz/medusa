"use client"

import { MAX_QUANTITY } from "@/lib/cart"
import type { Cart } from "@/lib/cart"
import CartView from "@/themes/default/cart-view"
import { ResetCartView } from "@/themes/default/reset-cart-view"
import { useCartMutation } from "./cart-mutation"

export function ResetCart() {
  const { mutate, pending, result } = useCartMutation()
  return <ResetCartView
    pending={pending}
    result={result}
    onReset={() => { void mutate({ action: "reset" }) }}
  />
}
export default function CartContents({ cart }: { cart: Cart | null }) {
  const { mutate, pending, result } = useCartMutation()
  const disabled = pending || result?.uncertain
  return <CartView
    cart={cart}
    pending={pending}
    result={result}
    disabled={disabled}
    maxQuantity={MAX_QUANTITY}
    onUpdate={(lineId, quantity) => { void mutate({ action: "update", lineId, quantity }) }}
    onRemove={(lineId) => { void mutate({ action: "remove", lineId }) }}
  />
}
