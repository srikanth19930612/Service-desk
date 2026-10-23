// Phase 82: currencies with exchange rates, picked on purchase orders.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("an admin lists a currency, sets its rate and a purchase order is raised in it", async ({ page }) => {
  test.setTimeout(120_000);
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/currencies");
  await expect(page.getByLabel("Base currency")).toBeVisible();
  // Start clean if an earlier run left it.
  const row = page.locator('tr[data-currency="ISK"]');
  if (await row.count()) {
    await row.getByRole("button", { name: "Delete" }).click();
    await expect(row).toHaveCount(0);
  }
  await page.getByLabel("Currency", { exact: true }).selectOption("ISK");
  await page.getByLabel(/^Exchange rate \(per 1/).fill("1.5");
  await page.getByRole("button", { name: "Add currency" }).click();
  await expect(row).toBeVisible();
  await expect(row).toContainText("Icelandic");

  // Configure the exchange rate in place.
  await row.getByLabel("Exchange rate of ISK").fill("2");
  await row.getByRole("button", { name: "Save rate" }).click();
  await expect(page.getByText("Exchange rate saved.")).toBeVisible();
  await expect(row.getByLabel("Exchange rate of ISK")).toHaveValue("2");

  // A purchase order in ISK shows its total in the base currency too.
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill("E2E P82 order in krona");
  await page.getByLabel("Currency", { exact: true }).selectOption("ISK");
  await page.getByLabel("Line 1 description").fill("Cables");
  await page.getByLabel("Line 1 quantity").fill("1");
  await page.getByLabel("Line 1 unit price").fill("500");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { name: "E2E P82 order in krona" })).toBeVisible();
  await expect(page.getByText(/^In [A-Z]{3}$/)).toBeVisible();

  // Clean up the currency; the order keeps its code.
  await page.goto("/admin/currencies");
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
});
