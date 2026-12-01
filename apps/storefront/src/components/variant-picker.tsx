"use client"

import { useState } from "react"
import { canPurchase, initialSelection, matchingVariants } from "@/lib/catalog"
import { useCartMutation } from "./cart-mutation"
import VariantPickerView from "@/themes/default/variant-picker-view"
import type { ProductOption, Variant } from "@/lib/catalog"

export default function VariantPicker({ handle, options, variants }: { handle: string; options: ProductOption[]; variants: Variant[] }) {
  const { mutate, pending, result } = useCartMutation()
  const [selection, setSelection] = useState(() => initialSelection(options, variants))
  const [explicitVariant, setExplicitVariant] = useState("")
  const matches = matchingVariants(options, variants, selection)
  const variant = matches.length === 1 ? matches[0] : matches.find((entry) => entry.id === explicitVariant)
  const complete = options.every((option) => Boolean(selection[option.id]))
  const purchaseAllowed = canPurchase(variant)

  function handleOptionChange(optionId: string, value: string) {
    setSelection({ ...selection, [optionId]: value })
    setExplicitVariant("")
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (complete && purchaseAllowed && variant) void mutate({ action: "add", handle, variantId: variant.id, quantity: 1 })
  }

  return <VariantPickerView
    options={options}
    variants={variants}
    matches={matches}
    selection={selection}
    explicitVariant={explicitVariant}
    variant={variant}
    complete={complete}
    purchaseAllowed={purchaseAllowed}
    pending={pending}
    result={result}
    onOptionChange={handleOptionChange}
    onVariantChange={setExplicitVariant}
    onSubmit={handleSubmit}
  />
}
