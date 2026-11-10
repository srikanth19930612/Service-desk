// Phase 92: a vendor's price for a product (Associated vendors), listed on the vendor, and used
// by an order line whose price is left empty.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a vendor's price for a product fills an order line left without a price", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/lookups/products");
  await page.getByRole("link", { name: "E2E P92 Router", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Associated vendors" })).toBeVisible();

  await page.getByLabel("Vendor", { exact: true }).selectOption({ label: "E2E P92 Vendor" });
  await page.getByRole("textbox", { name: "Price", exact: true }).fill("250");
  await page.getByLabel("Tax rate %").fill("5");
  await page.getByLabel("Warranty years").fill("1");
  await page.getByRole("button", { name: "Associate" }).click();
  const row = page.getByRole("row").filter({ hasText: "E2E P92 Vendor" });
  await expect(row).toContainText("250.00");
  await expect(row).toContainText("1 yrs, 0 months");
  // Once per vendor.
  await page.getByLabel("Vendor", { exact: true }).selectOption({ label: "E2E P92 Vendor" });
  await page.getByRole("textbox", { name: "Price", exact: true }).fill("1");
  await page.getByRole("button", { name: "Associate" }).click();
  await expect(page.getByText("This vendor already has a price for it; change that one.")).toBeVisible();

  await page.getByRole("link", { name: "Edit the price from E2E P92 Vendor" }).click();
  await expect(page.getByRole("heading", { name: "Change the price from E2E P92 Vendor" })).toBeVisible();
  await page.getByRole("textbox", { name: "Price", exact: true }).fill("260");
  await page.getByRole("button", { name: "Save price" }).click();
  await expect(row).toContainText("260.00");

  // The vendor lists what it sells.
  await row.getByRole("link", { name: "E2E P92 Vendor", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Products and services" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "E2E P92 Router" })).toContainText("260.00");

  // An order line without a price takes the vendor's price and tax rate.
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill("E2E P92 Routers");
  await page.getByLabel("Vendor").selectOption({ label: "E2E P92 Vendor" });
  await page.getByLabel("Line 1 product").selectOption({ label: "E2E P92 Router" });
  await page.getByLabel("Line 1 quantity").fill("2");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P92 Routers" })).toBeVisible();
  const line = page.getByRole("row").filter({ hasText: "E2E P92 Router" }).first();
  await expect(line).toContainText("260.00");
  await expect(line).toContainText("5%");
});
