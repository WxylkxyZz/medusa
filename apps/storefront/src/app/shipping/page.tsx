import type { Metadata } from "next"
import StoreLayout from "../store/layout"
import { ShippingView } from "@/themes/default"
import { getStore } from "@/lib/store"
import { shippingPolicyState } from "@/lib/policies"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Shipping | B2C Store", description: "Published shipping price and transit time." }

export default async function ShippingPage() {
  try {
    const { region } = await getStore()
    const state = shippingPolicyState(region.metadata, region.currencyCode)
    const displayRegion = { name: region.name, countryCode: region.countryCode, currencyCode: region.currencyCode }
    return <StoreLayout><ShippingView state={state} region={displayRegion} /></StoreLayout>
  } catch {
    return <StoreLayout><ShippingView state={{ status: "not-published", reason: "no-policy" }} /></StoreLayout>
  }
}
