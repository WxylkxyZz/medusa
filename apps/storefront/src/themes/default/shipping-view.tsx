import type { Region, ShippingState } from "./public-model-contract"
import { formatPrice } from "@/lib/catalog"
import { NotPublished, PolicyShell } from "./policy-shell"

export type ShippingViewProps = {
  state: ShippingState
  region?: Pick<Region, "name" | "countryCode" | "currencyCode">
}

export function formatDayRange({ min, max }: { min: number; max: number }): string {
  if (min === max) return `${min} ${min === 1 ? "day" : "days"}`
  return `${min}-${max} days`
}

export default function ShippingView({ state, region }: ShippingViewProps) {
  return (
    <PolicyShell title="Shipping information">
      {state.status === "published" && region ? <>
        <p className="policy-region muted" aria-label="Policy region">{region.name} · {region.countryCode.toUpperCase()} · {region.currencyCode.toUpperCase()}</p>
        <dl className="policy-list policy-card">
          <div className="policy-row"><dt>Service</dt><dd>{state.policy.service}</dd></div>
          <div className="policy-row"><dt>Shipping price</dt><dd>{formatPrice(state.policy.rate)}</dd></div>
          <div className="policy-row"><dt>Transit time</dt><dd>{formatDayRange(state.policy.transitDays)}</dd></div>
          <div className="policy-row"><dt>Taxes</dt><dd>{state.policy.taxInclusive ? "Included in the displayed price" : "Not included in the displayed price"}</dd></div>
        </dl>
        <p className="policy-note">Available shipping methods and final totals are confirmed during checkout.</p>
      </> : <NotPublished policy="Shipping" />}
    </PolicyShell>
  )
}
