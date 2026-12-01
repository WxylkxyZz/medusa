"use client"

import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import type { AddressInput, CheckoutAddress, CheckoutCart, CheckoutState } from "@/lib/checkout"
import type { MutationResult } from "@/lib/cart"
import { sendCheckoutMutation } from "@/lib/checkout-client"
import CheckoutView from "@/themes/default/checkout-view"

const emptyAddress = (address: CheckoutAddress | null): AddressInput => ({
  firstName: address?.firstName ?? "",
  lastName: address?.lastName ?? "",
  address1: address?.address1 ?? "",
  address2: address?.address2 ?? "",
  city: address?.city ?? "",
  province: address?.province ?? "",
  postalCode: address?.postalCode ?? "",
  countryCode: address?.countryCode ?? "",
  phone: address?.phone ?? "",
  company: address?.company ?? "",
})

type AddressKey = keyof AddressInput

export function useCheckoutMutation() {
  const router = useRouter()
  const locked = useRef(false)
  const [sending, setSending] = useState(false)
  const [refreshing, startTransition] = useTransition()
  const [result, setResult] = useState<MutationResult | null>(null)
  async function mutate(input: Parameters<typeof sendCheckoutMutation>[0]): Promise<MutationResult> {
    if (locked.current || refreshing || result?.uncertain) {
      return { ok: false, message: "Checkout is already updating. Refresh checkout before trying again." }
    }
    locked.current = true
    setSending(true)
    setResult(null)
    try {
      const response = await sendCheckoutMutation(input, typeof navigator === "undefined" ? undefined : navigator.locks)
      setResult(response)
      startTransition(() => { router.refresh() })
      return response
    } catch {
      const response = { ok: false, message: "We could not confirm the checkout change. Refresh checkout before trying again.", uncertain: true }
      setResult(response)
      startTransition(() => { router.refresh() })
      return response
    } finally {
      locked.current = false
      setSending(false)
    }
  }
  return { mutate, pending: sending || refreshing, result }
}

export default function CheckoutForm({ state }: { state: CheckoutState & { cart: CheckoutCart } }) {
  const [address, setAddress] = useState<AddressInput>(() => emptyAddress(state.cart.shippingAddress))
  const [sameBilling, setSameBilling] = useState(true)
  const [selectedOptionId, setSelectedOptionId] = useState(state.cart.shippingMethods[0]?.optionId ?? "")
  const { mutate, pending, result } = useCheckoutMutation()
  const disabled = pending || result?.uncertain === true

  async function saveAddress(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const response = await mutate({ action: "update-address", address, useSameBilling: sameBilling })
    if (response.ok) setSelectedOptionId("")
  }
  async function selectShipping(optionId: string) {
    setSelectedOptionId(optionId)
    const response = await mutate({ action: "select-shipping", optionId })
    if (!response.ok) setSelectedOptionId(state.cart.shippingMethods[0]?.optionId ?? "")
  }

  return <CheckoutView
    state={state}
    address={address}
    sameBilling={sameBilling}
    selectedOptionId={selectedOptionId}
    pending={pending}
    result={result}
    disabled={disabled}
    onAddressChange={(name: AddressKey, value) => setAddress((current) => ({ ...current, [name]: value }))}
    onSameBillingChange={setSameBilling}
    onSaveAddress={saveAddress}
    onSelectShipping={(id) => void selectShipping(id)}
  />
}
