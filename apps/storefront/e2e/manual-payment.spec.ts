import { expect, test } from "@playwright/test"

const expectedResourceDiagnostic = /^Failed to load resource: the server responded with a status of \d{3}\b/

test("guest checkout completes a Manual Payment order and shows a private confirmation", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:8000" })
  const page = await context.newPage()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const orderRequests: string[] = []

  page.on("console", (message) => {
    if (message.type() === "error" && !expectedResourceDiagnostic.test(message.text())) consoleErrors.push(message.text())
  })
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (url.pathname === "/api/checkout/orders" && request.method() === "POST") orderRequests.push(url.pathname)
  })

  try {
    await page.goto("/store", { waitUntil: "networkidle" })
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
    await page.getByLabel(/^Email/).fill("test.customer@example.com")
    await page.getByLabel(/First name/).fill("Test")
    await page.getByLabel(/Last name/).fill("Customer")
    await page.getByLabel(/Address line 1/).fill("1 Main Street")
    await page.getByLabel(/City/).fill("New York")
    await page.getByLabel(/Postal code/).fill("10001")
    await page.getByLabel(/Country code/).fill("us")
    await page.getByRole("button", { name: "Save address and load shipping", exact: true }).click()

    const standardShipping = page.getByRole("radio", { name: /Standard Shipping/ })
    await expect(standardShipping).toBeVisible()
    await standardShipping.check()
    await expect(page.getByText("Current cart method: Standard Shipping · $5.00 (before tax)", { exact: true })).toBeVisible()

    const manualPayment = page.getByRole("radio", { name: /Pay later \/ Bank transfer/ })
    await expect(manualPayment).toBeVisible()
    await expect(page.getByText(/We'll email you payment instructions after you place your order\./)).toBeVisible()
    await manualPayment.check()

    const placeOrder = page.getByRole("button", { name: "Place order", exact: true })
    await expect(placeOrder).toBeVisible()
    await expect(placeOrder).toBeEnabled()

    await placeOrder.evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await page.waitForURL("**/checkout/confirmation", { waitUntil: "networkidle" })

    await expect(page.getByRole("heading", { level: 1, name: "Order confirmed", exact: true })).toBeVisible()
    const orderNumber = await page.locator("header.catalog-heading p").filter({ hasText: "Order number" }).textContent()
    expect(orderNumber).toMatch(/#\d+/)
    expect(page.url()).toMatch(/\/checkout\/confirmation$/)
    expect(new URL(page.url()).search).toBe("")

    const totals = page.locator("dl.order-totals")
    await expect(totals.locator("dt").filter({ hasText: "Item subtotal" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$10.00")
    await expect(totals.locator("dt").filter({ hasText: "Shipping" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$5.00")
    await expect(totals.locator("dt").filter({ hasText: "Order total" }).locator("xpath=following-sibling::dd[1]")).toHaveText("$15.00")

    const shippingSection = page.locator("section").filter({ has: page.getByRole("heading", { name: "Shipping method", exact: true }) })
    await expect(shippingSection).toContainText("Standard Shipping")
    await expect(shippingSection).toContainText("$5.00 (before tax)")

    const orderItems = page.getByRole("list", { name: "Order items" })
    await expect(orderItems).toContainText("Test Product")
    await expect(orderItems).toContainText("Quantity: 1")

    await expect(page.getByText("test.customer@example.com", { exact: true })).toHaveCount(0)
    await expect(page.getByText("1 Main Street", { exact: true })).toHaveCount(0)
    expect(orderRequests).toHaveLength(1)
    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  } finally {
    await context.clearCookies()
    await context.close()
  }
})
