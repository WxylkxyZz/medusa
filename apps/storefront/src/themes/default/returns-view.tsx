import type { Region, ReturnsState } from "./public-model-contract"
import { NotPublished, PolicyShell } from "./policy-shell"

export type ReturnsViewProps = {
  state: ReturnsState
  region?: Pick<Region, "name" | "countryCode">
}

export default function ReturnsView({ state, region }: ReturnsViewProps) {
  return (
    <PolicyShell title="Returns">
      {state.status === "published" && region ? <>
        <p className="policy-region muted" aria-label="Policy region">{region.name} · {region.countryCode.toUpperCase()}</p>
        <dl className="policy-list policy-card">
          <div className="policy-row"><dt>Return window</dt><dd>{state.policy.windowDays} {state.policy.windowDays === 1 ? "day" : "days"} after delivery</dd></div>
          {state.policy.method && <div className="policy-row"><dt>Return method</dt><dd>{state.policy.method === "mail" ? "By mail" : state.policy.method}</dd></div>}
          {state.policy.freeReturns !== null && <div className="policy-row"><dt>Return shipping</dt><dd>{state.policy.freeReturns ? "Free" : "Paid by the customer"}</dd></div>}
        </dl>
      </> : <NotPublished policy="Returns" />}
    </PolicyShell>
  )
}
