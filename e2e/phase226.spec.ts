import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 226: a purchase order custom view on its totals, worked out from the lines as the order's
// page shows them (global setup removes the "E2E " orders).

async function createOrder(page: Page, title: string, quantity: string, price: string) {
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill(quantity);
  await page.getByLabel("Line 1 unit price").fill(price);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("a purchase order custom view on the total cost and the sub total", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const one = `E2E P226 ${run} One monitor`;
  const ten = `E2E P226 ${run} Ten monitors`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createOrder(page, one, "1", "280");
  await createOrder(page, ten, "10", "280");

  await page.goto(`/purchases?view=all&q=${encodeURIComponent(`E2E P226 ${run}`)}`);
  await expect(page.getByRole("link", { name: one })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: ten })).toBeVisible();

  // The totals are offered as the order's page names them, with no empty test.
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  for (const label of ["Sub total", "Total (net)", "Total cost"]) await expect(form.getByLabel("Column 1").locator("option", { hasText: label })).toHaveCount(1);
  await form.getByLabel("Column 1").selectOption({ label: "Total cost" });
  await expect(form.getByLabel("Operator 1").locator("option", { hasText: "is empty" })).toHaveCount(0);

  // Over 1,000: ten monitors (2,800), not one (280).
  await form.getByLabel("Operator 1").selectOption({ label: "greater than" });
  await form.getByLabel("Value 1").fill("1000");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=/);
  await expect(page.getByRole("link", { name: ten })).toBeVisible();
  await expect(page.getByRole("link", { name: one })).toHaveCount(0);

  // The sub total between 100 and 500, given the other way round: the one monitor.
  await openDetails(menu(page, "custom-view"));
  await form.getByLabel("Column 1").selectOption({ label: "Sub total" });
  await form.getByLabel("Operator 1").selectOption({ label: "between" });
  await form.getByLabel("From 1").fill("500");
  await form.getByLabel("To 1").fill("100");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: one })).toBeVisible();
  await expect(page.getByRole("link", { name: ten })).toHaveCount(0);
});
