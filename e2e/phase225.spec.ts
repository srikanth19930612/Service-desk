import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 225: the purchase order's other stored columns in its custom views (global setup removes
// the "E2E " orders).

async function createOrder(page: Page, title: string, shipping: string, terms: string) {
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill("1");
  await page.getByLabel("Line 1 unit price").fill("280");
  await page.getByLabel("Shipping cost", { exact: true }).fill(shipping);
  await page.getByLabel("Terms", { exact: true }).fill(terms);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("a purchase order custom view on the shipping cost and the terms", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const courier = `E2E P225 ${run} Courier`;
  const freight = `E2E P225 ${run} Freight`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createOrder(page, courier, "15", "Net 30 days");
  await createOrder(page, freight, "450", "Advance payment");

  await page.goto(`/purchases?view=all&q=${encodeURIComponent(`E2E P225 ${run}`)}`);
  await expect(page.getByRole("link", { name: courier })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: freight })).toBeVisible();

  // Shipping cost over 100: the freight order only.
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  for (const label of ["PO number", "Currency", "Shipping cost", "Terms", "Signing authority"]) await expect(form.getByLabel("Column 1").locator("option", { hasText: label })).toHaveCount(1);
  await form.getByLabel("Column 1").selectOption({ label: "Shipping cost" });
  // Every order has a shipping cost (0 by default): no empty test.
  await expect(form.getByLabel("Operator 1").locator("option", { hasText: "is empty" })).toHaveCount(0);
  await form.getByLabel("Operator 1").selectOption({ label: "greater than" });
  await form.getByLabel("Value 1").fill("100");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=/);
  await expect(page.getByRole("link", { name: freight })).toBeVisible();
  await expect(page.getByRole("link", { name: courier })).toHaveCount(0);

  // The terms, in any case.
  await openDetails(menu(page, "custom-view"));
  await form.getByLabel("Column 1").selectOption({ label: "Terms" });
  await form.getByLabel("Operator 1").selectOption({ label: "contains" });
  await form.getByLabel("Value 1").fill("NET 30");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: courier })).toBeVisible();
  await expect(page.getByRole("link", { name: freight })).toHaveCount(0);
});
