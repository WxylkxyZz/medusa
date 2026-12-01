import { expect, test } from "@playwright/test"

// Chromium reports expected non-2xx document/asset fetches as console errors.
// Ignore only those resource status lines; every other console/page error fails.
const expectedResourceDiagnostic = /^Failed to load resource: the server responded with a status of \d{3}\b/

test("catalog product and guest cart flow against the real local store", async ({ browser, baseURL }) => {
  // A fresh, disposable context keeps this run isolated from other browser state.
  const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:8000" })
  const page = await context.newPage()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  let cartItemAdded = false

  page.on("console", (message) => {
    if (message.type() === "error" && !expectedResourceDiagnostic.test(message.text())) consoleErrors.push(message.text())
  })
  page.on("pageerror", (error) => pageErrors.push(error.message))

  try {
    // Catalog: the published local Test Product is visible with its price.
    const catalogResponse = await page.goto("/store", { waitUntil: "networkidle" })
    expect(catalogResponse?.status()).toBe(200)
    await expect(page.getByRole("heading", { level: 1, name: "All products" })).toBeVisible()
    const testProductCard = page.getByRole("list", { name: "Products" }).getByRole("listitem")
      .filter({ has: page.getByRole("heading", { level: 2, name: "Test Product", exact: true }) })
    await expect(testProductCard).toHaveCount(1)
    await expect(testProductCard.getByText("$10.00", { exact: true })).toBeVisible()

    // Detail: real TEST-001 / One Size variant facts, then add a single item.
    await testProductCard.getByRole("link").click()
    await page.waitForURL("**/store/test-product")
    await expect(page.getByRole("heading", { level: 1, name: "Test Product" })).toBeVisible()
    await expect(page.getByLabel("Size", { exact: true })).toHaveValue("One Size")
    await expect(page.getByText("SKU: TEST-001", { exact: true })).toBeVisible()
    await expect(page.getByText("$10.00", { exact: true }).first()).toBeVisible()
    await expect(page.getByText("In stock", { exact: true })).toBeVisible()

    const addToCart = page.getByRole("button", { name: "Add to cart", exact: true })
    await expect(addToCart).toBeEnabled()
    await addToCart.click()
    cartItemAdded = true
    await expect(page.getByRole("status").filter({ hasText: "Item added to your cart." })).toBeVisible()

    // Cart: the guest cart line shows quantity 1 and a $10 estimate.
    await page.getByRole("link", { name: "View cart", exact: true }).click()
    await page.waitForURL("**/cart")
    await expect(page.getByRole("heading", { level: 1, name: "Your cart" })).toBeVisible()
    await expect(page.getByRole("heading", { level: 2, name: "Test Product" })).toBeVisible()
    await expect(page.getByRole("spinbutton", { name: /Quantity/ })).toHaveValue("1")
    await expect(page.getByText("Estimated line total: $10.00", { exact: true })).toBeVisible()
    const totals = page.getByRole("complementary", { name: "Estimated totals (USD)" })
    await expect(totals).toContainText("Items subtotal (before tax)")
    await expect(totals.locator("dd.price")).toHaveText("$10.00")

    // Quantity 3 drives both the line and the store-reported totals to $30.
    await page.getByRole("spinbutton", { name: /Quantity/ }).fill("3")
    await page.getByRole("button", { name: /^Update/ }).click()
    await expect(page.getByRole("status").filter({ hasText: "Quantity updated." })).toBeVisible()
    await expect(page.getByRole("spinbutton", { name: /Quantity/ })).toHaveValue("3")
    await expect(page.getByText("Estimated line total: $30.00", { exact: true })).toBeVisible()
    await expect(totals.locator("dd.price")).toHaveText("$30.00")

    // Removing the only line returns the empty-cart presentation, not totals.
    await page.getByRole("button", { name: /^Remove/ }).click()
    await expect(page.getByRole("status").filter({ hasText: "Item removed." })).toBeVisible()
    await expect(page.getByRole("heading", { level: 2, name: "Your cart is empty" })).toBeVisible()
    await expect(page.getByText("Choose an available product option to start shopping.", { exact: true })).toBeVisible()
    await expect(page.getByRole("link", { name: "Browse products", exact: true })).toBeVisible()
    await expect(page.getByRole("list", { name: "Cart items" })).toHaveCount(0)
    await expect(totals).toHaveCount(0)

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  } finally {
    if (cartItemAdded) {
      try {
        await page.goto("/cart", { waitUntil: "domcontentloaded" })
        const cartLines = page.getByRole("list", { name: "Cart items" }).getByRole("listitem")
        for (let attempt = 0; attempt < 20 && await cartLines.first().isVisible().catch(() => false); attempt++) {
          const lineCount = await cartLines.count()
          await cartLines.first().getByRole("button", { name: /^Remove/ }).click()
          await expect(cartLines).toHaveCount(lineCount - 1, { timeout: 5000 }).catch(() => {})
        }
      } catch {}
    }
    await page.evaluate(() => {
      window.localStorage.clear()
      window.sessionStorage.clear()
    }).catch(() => {})
    await context.clearCookies()
    await context.close()
  }
})
