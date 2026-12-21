import { expect, test } from "@playwright/test"

const expectedResourceDiagnostic = /^Failed to load resource: the server responded with a status of \d{3}\b/
const directBackendPath = /^\/(?:store\/(?:carts|payment-collections|payment-providers|orders|shipping-options|regions|products)|admin\/)/i

test("guest checkout address and real shipping option flow", async ({ browser, baseURL }) => {
  // The shared Playwright config disables trace/video; this disposable context has no persistent storage.
  const storefrontBase = baseURL ?? "http://localhost:8000"
  const storefrontOrigin = new URL(storefrontBase).origin
  const context = await browser.newContext({ baseURL: storefrontBase })
  const page = await context.newPage()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const forbiddenRequests: string[] = []

  page.on("console", (message) => {
    if (message.type() === "error" && !expectedResourceDiagnostic.test(message.text())) consoleErrors.push(message.text())
  })
  page.on("pageerror", (error) => pageErrors.push(error.message))
  await context.route("**/*", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const sameOriginCheckoutApi = url.origin === storefrontOrigin && (path === "/api/checkout" || path.startsWith("/api/checkout/"))
    const directBackend = !sameOriginCheckoutApi && (directBackendPath.test(path) || (url.origin !== storefrontOrigin && path.startsWith("/store/")))
    if (directBackend) {
      forbiddenRequests.push(`${request.method()} ${path}`)
      await route.abort("blockedbyclient")
      return
    }
    await route.continue()
  })

  try {
    const catalogResponse = await page.goto("/store", { waitUntil: "networkidle" })
    expect(catalogResponse?.status()).toBe(200)
    const testProductCard = page.getByRole("list", { name: "Products" }).getByRole("listitem")
      .filter({ has: page.getByRole("heading", { level: 2, name: "Test Product", exact: true }) })
    await expect(testProductCard).toHaveCount(1)
    await testProductCard.getByRole("link").click()
    await page.waitForURL("**/store/test-product")
    await expect(page.getByRole("heading", { level: 1, name: "Test Product", exact: true })).toBeVisible()

    const addToCart = page.getByRole("button", { name: "Add to cart", exact: true })
    await expect(addToCart).toBeEnabled()
    await addToCart.click()
    await expect(page.getByRole("status").filter({ hasText: "Item added to your cart." })).toBeVisible()

    await page.goto("/checkout", { waitUntil: "networkidle" })
    await expect(page.getByRole("heading", { level: 1, name: "Checkout", exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { level: 2, name: "Shipping address", exact: true })).toBeVisible()

    await page.getByLabel(/^Email/).fill("test.customer@example.com")
    await page.getByLabel(/First name/).fill("Test")
    await page.getByLabel(/Last name/).fill("Customer")
    await page.getByLabel(/Address line 1/).fill("1 Main Street")
    await page.getByLabel(/City/).fill("New York")
    await page.getByLabel(/Postal code/).fill("10001")
    await page.getByLabel(/Country code/).fill("us")
    await expect(page.getByLabel(/Use this address for billing/)).toBeChecked()
    await page.getByRole("button", { name: "Save address and load shipping", exact: true }).click()

    const standardShipping = page.getByRole("radio", { name: /Standard Shipping/ })
    await expect(standardShipping).toHaveCount(1)
    await expect(standardShipping).toBeVisible()
    const standardShippingOption = page.locator("label.shipping-option").filter({ hasText: "Standard Shipping" })
    await expect(standardShippingOption).toContainText("$5.00 (before tax)")
    await standardShipping.check()
    await expect(page.getByText("Current cart method: Standard Shipping · $5.00 (before tax)", { exact: true })).toBeVisible()

    const totals = page.locator("dl.checkout-totals")
    await expect(totals.locator("dt").filter({ hasText: "Items subtotal (before tax)" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$10.00")
    await expect(totals.locator("dt").filter({ hasText: "Shipping reported by store" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$5.00")
    await expect(totals.locator("dt").filter({ hasText: "Estimated total reported by store" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$15.00")

    await page.reload({ waitUntil: "networkidle" })
    await expect(page.getByRole("radio", { name: /Standard Shipping/ })).toBeChecked()
    await expect(page.getByText("Current cart method: Standard Shipping · $5.00 (before tax)", { exact: true })).toBeVisible()
    await expect(totals.locator("dt").filter({ hasText: "Items subtotal (before tax)" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$10.00")
    await expect(totals.locator("dt").filter({ hasText: "Shipping reported by store" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$5.00")
    await expect(totals.locator("dt").filter({ hasText: "Estimated total reported by store" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$15.00")
    await expect(page.getByRole("radio", { name: /Pay later \/ Bank transfer/ })).toBeVisible()
    await expect(page.getByText(/We'll email you payment instructions after you place your order\./)).toBeVisible()
    await expect(page.getByRole("button", { name: "Place order", exact: true })).toHaveCount(0)

    expect(forbiddenRequests).toEqual([])
    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  } finally {
    try {
      await page.goto("/cart", { waitUntil: "domcontentloaded", timeout: 10_000 })
      const remove = page.getByRole("button", { name: /^Remove/ }).first()
      if (await remove.count() && await remove.isVisible()) await remove.click()
    } catch {
      // Cleanup is best effort so a failed checkout assertion remains the test failure.
    }
    await page.evaluate(() => {
      localStorage.clear()
      sessionStorage.clear()
    }).catch(() => undefined)
    await context.clearCookies()
    await context.close()
  }
})
