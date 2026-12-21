"use client"

import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import type { AddressInput, CheckoutAddress, CheckoutCart, CheckoutState } from "@/lib/checkout"
import type { MutationResult } from "@/lib/cart"
import { sendCheckoutMutation, sendCheckoutOrder } from "@/lib/checkout-client"
import type { CheckoutOrderResult } from "@/lib/checkout-client"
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
  const [placing, setPlacing] = useState(false)
  const [refreshing, startTransition] = useTransition()
  const [result, setResult] = useState<MutationResult | null>(null)
  const [orderResult, setOrderResult] = useState<MutationResult | null>(null)

  async function mutate(input: Parameters<typeof sendCheckoutMutation>[0]): Promise<MutationResult> {
    if (locked.current || refreshing || result?.uncertain) {
      return { ok: false, message: "Checkout is already updating. Refresh checkout before trying again." }
    }
    locked.current = true
    setSending(true)
    setResult(null)
    setOrderResult(null)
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

  async function placeOrder(providerId: string): Promise<CheckoutOrderResult> {
    if (locked.current || refreshing || result?.uncertain) {
      return { ok: false, message: "Checkout is already updating. Wait for it to finish before placing your order.", uncertain: false }
    }
    locked.current = true
    setPlacing(true)
    setResult(null)
    setOrderResult(null)
    let keepLocked = false
    try {
      const response = await sendCheckoutOrder(providerId, typeof navigator === "undefined" ? undefined : navigator.locks)
      if (response.ok) {
        router.replace(response.redirectTo)
        keepLocked = true
        return response
      }
      setOrderResult({ ok: false, message: response.message, uncertain: response.uncertain })
      return response
    } catch {
      const response = {
        ok: false as const,
        message: "We could not confirm your order. It may have been placed. No automatic retry was sent. Your cart is still saved; retry placing this same cart to reconcile without creating a duplicate order.",
        uncertain: true,
      }
      setOrderResult(response)
      return response
    } finally {
      if (!keepLocked) {
        locked.current = false
        setPlacing(false)
      }
    }
  }

  return { mutate, placeOrder, pending: sending || placing || refreshing, placing, result, orderResult }
}

export default function CheckoutForm({ state }: { state: CheckoutState & { cart: CheckoutCart } }) {
  const [address, setAddress] = useState<AddressInput>(() => emptyAddress(state.cart.shippingAddress))
  const [email, setEmail] = useState(state.cart.email ?? "")
  const [sameBilling, setSameBilling] = useState(true)
  const [selectedOptionId, setSelectedOptionId] = useState(state.cart.shippingMethods[0]?.optionId ?? "")
  const [selectedProviderId, setSelectedProviderId] = useState(() => {
    const selected = state.cart.selectedPaymentProviderId
    return selected && state.paymentProviders.some((provider) => provider.id === selected && provider.supported) ? selected : ""
  })
  const { mutate, placeOrder, pending, placing, result, orderResult } = useCheckoutMutation()
  const disabled = pending || result?.uncertain === true

  async function saveAddress(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const response = await mutate({ action: "update-address", address, email, useSameBilling: sameBilling })
    if (response.ok) {
      setSelectedOptionId("")
      setSelectedProviderId("")
    }
  }
  async function selectShipping(optionId: string) {
    setSelectedOptionId(optionId)
    const response = await mutate({ action: "select-shipping", optionId })
    if (!response.ok) setSelectedOptionId(state.cart.shippingMethods[0]?.optionId ?? "")
    else setSelectedProviderId("")
  }
  async function selectPayment(providerId: string) {
    const previous = selectedProviderId
    setSelectedProviderId(providerId)
    const response = await mutate({ action: "select-payment", providerId })
    if (!response.ok) setSelectedProviderId(previous)
  }
  async function submitOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || result?.uncertain) return
    const provider = state.paymentProviders.find((entry) => entry.id === selectedProviderId && entry.supported)
    if (!provider) return
    await placeOrder(provider.id)
  }

  return <CheckoutView
    state={state}
    address={address}
    email={email}
    sameBilling={sameBilling}
    selectedOptionId={selectedOptionId}
    selectedProviderId={selectedProviderId}
    pending={pending}
    placing={placing}
    result={result}
    orderResult={orderResult}
    disabled={disabled}
    onAddressChange={(name: AddressKey, value) => setAddress((current) => ({ ...current, [name]: value }))}
    onEmailChange={setEmail}
    onSameBillingChange={setSameBilling}
    onSaveAddress={saveAddress}
    onSelectShipping={(id) => void selectShipping(id)}
    onSelectPayment={(id) => void selectPayment(id)}
    onPlaceOrder={(event) => void submitOrder(event)}
  />
}
