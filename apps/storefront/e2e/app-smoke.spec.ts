import { expect, test } from "@playwright/test"

function collectBrowserErrors(page: import("@playwright/test").Page) {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []

  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text())
  })
  page.on("pageerror", (error) => pageErrors.push(error.message))

  return { consoleErrors, pageErrors }
}

test("home page renders its public shell without browser errors", async ({ page }) => {
  const errors = collectBrowserErrors(page)
  const response = await page.goto("/", { waitUntil: "networkidle" })

  expect(response?.status()).toBe(200)
  await expect(page.getByRole("heading", { name: "Product browsing", exact: true })).toBeVisible()
  expect(await page.locator("main").count()).toBe(1)
  expect(await page.locator("h1").count()).toBe(1)
  expect(await page.locator('a[href="/store"]').count()).toBe(1)
  expect(await page.locator('a[href="/cart"]').count()).toBe(1)
  expect(errors.pageErrors).toEqual([])
  expect(errors.consoleErrors).toEqual([])
})

test("unknown routes render the global not-found shell", async ({ page }) => {
  const errors = collectBrowserErrors(page)
  const response = await page.goto("/__browser-smoke-missing__", { waitUntil: "networkidle" })

  expect(response?.status()).toBe(404)
  await expect(page.getByRole("heading", { name: "Page not found", exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Browse products", exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Back to home", exact: true })).toBeVisible()
  expect(await page.locator("main").count()).toBe(1)
  expect(await page.locator("header").count()).toBe(1)
  expect(await page.locator("footer").count()).toBe(1)
  await expect(page.locator("body")).not.toContainText(/Product browsing|SKU|inventory|add to cart|No products found|Product details/i)
  expect(errors.pageErrors).toEqual([])
})
