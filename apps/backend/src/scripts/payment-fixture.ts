/**
 * LOCAL-ONLY payment fixture values and pure helpers.
 *
 * Medusa 2.23 always registers the built-in system (manual) payment provider
 * as `pp_system_default`. These dependency-free helpers merge that provider
 * into an existing region list without dropping providers such as Stripe,
 * and verify the persisted association after the workflow write.
 */

export const LOCAL_PAYMENT_FIXTURE = {
  providerId: "pp_system_default",
} as const

export type PaymentProviderMergeResult = {
  existingIds: string[]
  providerIds: string[]
  added: boolean
  deduplicated: boolean
  problems: string[]
}

type PaymentProviderExtraction = {
  ids: string[]
  duplicateIds: string[]
  problems: string[]
}

function asTrimmedString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

function getProviderRawId(provider: unknown): unknown {
  if (typeof provider === "string") {
    return provider
  }

  if (
    typeof provider === "object" &&
    provider !== null &&
    !Array.isArray(provider)
  ) {
    return (provider as { id?: unknown }).id
  }

  return undefined
}

function extractPaymentProviderIds(
  providers: unknown
): PaymentProviderExtraction {
  const ids: string[] = []
  const duplicateIds: string[] = []
  const problems: string[] = []

  if (providers === undefined || providers === null) {
    return { ids, duplicateIds, problems }
  }

  if (!Array.isArray(providers)) {
    return {
      ids,
      duplicateIds,
      problems: ["region payment providers must be a list"],
    }
  }

  providers.forEach((provider, index) => {
    const id = asTrimmedString(getProviderRawId(provider))
    if (!id) {
      problems.push(
        `region payment provider at index ${index} does not have a valid id`
      )
      return
    }

    if (ids.includes(id)) {
      duplicateIds.push(id)
      return
    }

    ids.push(id)
  })

  return { ids, duplicateIds, problems }
}

export function mergeRegionPaymentProviders(
  providers: unknown,
  requiredProviderId: string = LOCAL_PAYMENT_FIXTURE.providerId
): PaymentProviderMergeResult {
  const requiredId = asTrimmedString(requiredProviderId)
  const { ids, duplicateIds, problems } = extractPaymentProviderIds(providers)

  if (!requiredId) {
    problems.push("the required payment provider id must be a non-empty string")
  }

  const providerIds = [...ids]
  let added = false
  if (requiredId && !providerIds.includes(requiredId)) {
    providerIds.push(requiredId)
    added = true
  }

  return {
    existingIds: ids,
    providerIds,
    added,
    deduplicated: duplicateIds.length > 0,
    problems,
  }
}

export function paymentProviderAssociationProblems(
  providers: unknown,
  requiredProviderId: string = LOCAL_PAYMENT_FIXTURE.providerId,
  expectedProviderIds: readonly string[] = []
): string[] {
  const { ids, duplicateIds, problems } = extractPaymentProviderIds(providers)
  const requiredId = asTrimmedString(requiredProviderId)

  if (!requiredId) {
    problems.push("the required payment provider id must be a non-empty string")
    return problems
  }

  if (duplicateIds.length) {
    problems.push(
      `region payment providers contain duplicate ids: ${Array.from(
        new Set(duplicateIds)
      ).join(", ")}`
    )
  }

  const requiredCount = Array.isArray(providers)
    ? providers.reduce(
        (count, provider) =>
          asTrimmedString(getProviderRawId(provider)) === requiredId
            ? count + 1
            : count,
        0
      )
    : 0

  if (requiredCount === 0) {
    problems.push(`region is missing payment provider ${requiredId}`)
  } else if (requiredCount > 1) {
    problems.push(
      `region has duplicate payment provider associations for ${requiredId}`
    )
  }

  const missingExpected = expectedProviderIds.filter((id) => !ids.includes(id))
  if (missingExpected.length) {
    problems.push(
      `region is missing payment providers: ${missingExpected.join(", ")}`
    )
  }

  return problems
}
