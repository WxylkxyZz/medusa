import type { Metadata } from "next"
import StoreLayout from "../store/layout"
import { ReturnsView } from "@/themes/default"
import { getStore } from "@/lib/store"
import { returnsPolicyState } from "@/lib/policies"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Returns | B2C Store", description: "Published returns terms." }

export default async function ReturnsPage() {
  try {
    const { region } = await getStore()
    const state = returnsPolicyState(region.metadata)
    const displayRegion = { name: region.name, countryCode: region.countryCode }
    return <StoreLayout><ReturnsView state={state} region={displayRegion} /></StoreLayout>
  } catch {
    return <StoreLayout><ReturnsView state={{ status: "not-published", reason: "no-policy" }} /></StoreLayout>
  }
}
