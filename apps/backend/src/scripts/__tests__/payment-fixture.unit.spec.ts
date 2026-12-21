import {
  LOCAL_PAYMENT_FIXTURE,
  mergeRegionPaymentProviders,
  paymentProviderAssociationProblems,
} from "../payment-fixture"

describe("local payment fixture", () => {
  it("uses the built-in manual payment provider id", () => {
    expect(LOCAL_PAYMENT_FIXTURE.providerId).toBe("pp_system_default")
  })

  it("preserves existing providers and appends the manual provider", () => {
    const result = mergeRegionPaymentProviders([
      { id: "pp_stripe_stripe" },
      { id: "pp_paypal_paypal" },
    ])

    expect(result).toEqual({
      existingIds: ["pp_stripe_stripe", "pp_paypal_paypal"],
      providerIds: [
        "pp_stripe_stripe",
        "pp_paypal_paypal",
        "pp_system_default",
      ],
      added: true,
      deduplicated: false,
      problems: [],
    })
  })

  it("does not duplicate an existing manual provider", () => {
    const result = mergeRegionPaymentProviders([
      "pp_stripe_stripe",
      { id: "pp_system_default" },
    ])

    expect(result).toEqual({
      existingIds: ["pp_stripe_stripe", "pp_system_default"],
      providerIds: ["pp_stripe_stripe", "pp_system_default"],
      added: false,
      deduplicated: false,
      problems: [],
    })
  })

  it("deduplicates repeated provider ids while preserving order", () => {
    const result = mergeRegionPaymentProviders([
      { id: "pp_stripe_stripe" },
      "pp_stripe_stripe",
      { id: "pp_system_default" },
      "pp_system_default",
    ])

    expect(result.existingIds).toEqual([
      "pp_stripe_stripe",
      "pp_system_default",
    ])
    expect(result.providerIds).toEqual([
      "pp_stripe_stripe",
      "pp_system_default",
    ])
    expect(result.added).toBe(false)
    expect(result.deduplicated).toBe(true)
    expect(result.problems).toEqual([])
  })

  it("treats a missing provider list as empty", () => {
    for (const providers of [undefined, null, []]) {
      const result = mergeRegionPaymentProviders(providers)

      expect(result.providerIds).toEqual(["pp_system_default"])
      expect(result.added).toBe(true)
      expect(result.problems).toEqual([])
    }
  })

  it("reports invalid provider values instead of dropping them silently", () => {
    const nonList = mergeRegionPaymentProviders("pp_stripe_stripe")
    expect(nonList.providerIds).toEqual(["pp_system_default"])
    expect(nonList.problems).toEqual([
      "region payment providers must be a list",
    ])

    const invalidEntries = mergeRegionPaymentProviders([
      null,
      "",
      { id: 42 },
      { id: "   " },
      { id: "pp_stripe_stripe" },
    ])
    expect(invalidEntries.providerIds).toEqual([
      "pp_stripe_stripe",
      "pp_system_default",
    ])
    expect(invalidEntries.added).toBe(true)
    expect(invalidEntries.problems).toEqual([
      "region payment provider at index 0 does not have a valid id",
      "region payment provider at index 1 does not have a valid id",
      "region payment provider at index 2 does not have a valid id",
      "region payment provider at index 3 does not have a valid id",
    ])

    const invalidRequiredId = mergeRegionPaymentProviders([], "  ")
    expect(invalidRequiredId.providerIds).toEqual([])
    expect(invalidRequiredId.added).toBe(false)
    expect(invalidRequiredId.problems).toEqual([
      "the required payment provider id must be a non-empty string",
    ])
  })

  it("verifies the persisted association exists exactly once", () => {
    expect(
      paymentProviderAssociationProblems(
        [{ id: "pp_stripe_stripe" }, { id: "pp_system_default" }],
        "pp_system_default",
        ["pp_stripe_stripe", "pp_system_default"]
      )
    ).toEqual([])

    expect(
      paymentProviderAssociationProblems([{ id: "pp_stripe_stripe" }])
    ).toEqual(["region is missing payment provider pp_system_default"])

    expect(
      paymentProviderAssociationProblems([
        { id: "pp_system_default" },
        { id: "pp_system_default" },
      ])
    ).toEqual([
      "region payment providers contain duplicate ids: pp_system_default",
      "region has duplicate payment provider associations for pp_system_default",
    ])
  })

  it("verifies expected providers are retained and reports invalid values", () => {
    expect(
      paymentProviderAssociationProblems(
        [{ id: "pp_system_default" }],
        "pp_system_default",
        ["pp_stripe_stripe", "pp_system_default"]
      )
    ).toEqual(["region is missing payment providers: pp_stripe_stripe"])

    expect(paymentProviderAssociationProblems("not-a-list")).toEqual([
      "region payment providers must be a list",
      "region is missing payment provider pp_system_default",
    ])

    expect(
      paymentProviderAssociationProblems([
        { id: "pp_system_default" },
        null,
      ])
    ).toEqual(["region payment provider at index 1 does not have a valid id"])
  })
})
