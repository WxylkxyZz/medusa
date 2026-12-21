import { createRequire } from "node:module"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

const seedFile = "/app/apps/backend/site-seed/index.cjs"
type SeedContext = { container: MedusaContainer; args?: string[] }

export default async function bootstrapSite(context: SeedContext) {
  const requireSeed = createRequire(__filename)
  let resolved: string
  try {
    resolved = requireSeed.resolve(seedFile)
  } catch {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Mount the deployment's site seed at /app/apps/backend/site-seed/index.cjs"
    )
  }
  const seed: unknown = requireSeed(resolved)
  if (typeof seed !== "function") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The site seed must export an async function via module.exports"
    )
  }
  await seed(context)
}
