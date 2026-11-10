// Phase 94: a product type's own asset fields: added from the product type's page, shown when
// a new asset of that type is added, and kept on the asset.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a product type's own field shows on new assets of that type", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/lookups/product-types");
  await page.getByRole("link", { name: "E2E P94 Scanner", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fields" })).toBeVisible();
  await page.getByRole("link", { name: "New field for this type" }).click();
  await expect(page.getByLabel("Product type")).toHaveValue(/.+/);
  await page.getByLabel("Label").fill("E2E P94 Resolution");
  await page.getByLabel("Mandatory").check();
  await page.getByRole("button", { name: "Save" }).click();
  // Back on the product type, which lists it.
  await expect(page.getByRole("heading", { name: "Fields" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E P94 Resolution" })).toBeVisible();

  // Without a type, the form has only the fields for every asset.
  await page.goto("/assets/new");
  await expect(page.getByLabel(/E2E P94 Resolution/)).toHaveCount(0);
  await page.getByLabel("Type of asset to add").selectOption({ label: "E2E P94 Scanner" });
  await page.getByRole("button", { name: "Show its fields" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New asset: E2E P94 Scanner" })).toBeVisible();
  // Only the type's products are offered.
  await expect(page.getByLabel("Product").locator("option")).toHaveText(["— Select —", "E2E P94 Scan 3000 (E2E P94 Scanner)"]);
  await page.getByLabel("Name", { exact: true }).fill("E2E P94 Front desk scanner");
  await page.getByLabel("Product").selectOption({ label: "E2E P94 Scan 3000 (E2E P94 Scanner)" });
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByText("Check the highlighted fields.")).toBeVisible();
  await page.getByLabel(/E2E P94 Resolution/).fill("600 dpi");
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P94 Front desk scanner" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Additional fields" })).toContainText("600 dpi");
});
