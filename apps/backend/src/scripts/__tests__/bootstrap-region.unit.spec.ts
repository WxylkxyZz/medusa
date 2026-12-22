import type { MedusaContainer } from "@medusajs/framework/types"
import { loadVerifiedUnitedStatesRegion } from "../bootstrap-local"

describe("local bootstrap region verification", () => {
  function containerWithRegions(regions: unknown[]) {
    const graph = jest.fn().mockResolvedValue({ data: regions })
    const container = {
      resolve: jest.fn().mockReturnValue({ graph }),
    } as unknown as MedusaContainer
    return { container, graph }
  }

  it("re-reads persisted countries rather than trusting the creation result", async () => {
    const persisted = { id: "reg_us", currency_code: "usd", countries: [{ iso_2: "us" }] }
    const { container, graph } = containerWithRegions([persisted])
    await expect(loadVerifiedUnitedStatesRegion(container, "reg_us")).resolves.toEqual(persisted)
    expect(graph).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: "region",
        fields: expect.arrayContaining(["id", "currency_code", "countries.*"]),
      }),
      { throwIfKeyNotFound: false }
    )
  })

  it("rejects a persisted region without the US country", async () => {
    const { container } = containerWithRegions([
      { id: "reg_us", currency_code: "usd", countries: [] },
    ])
    await expect(loadVerifiedUnitedStatesRegion(container, "reg_us"))
      .rejects.toThrow("not configured for country us")
  })

  it("rejects a region with the wrong currency", async () => {
    const { container } = containerWithRegions([
      { id: "reg_us", currency_code: "eur", countries: [{ iso_2: "us" }] },
    ])
    await expect(loadVerifiedUnitedStatesRegion(container, "reg_us"))
      .rejects.toThrow("not configured for USD")
  })
})
