import { expect, test } from "@playwright/test";

test("Chromium launches and renders a local data URL", async ({ page }) => {
  await page.goto("data:text/html,<title>Playwright%20runtime%20smoke</title>");
  await expect(page).toHaveTitle("Playwright runtime smoke");
});
