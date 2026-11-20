import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 266: the reference's item-level cost center on the purchase order list. An order's line gets a
// cost centre; the List view's "Item cost center" column, chosen in the Columns menu, shows it. The
// columns are put back afterwards (global setup removes the "E2E " orders).

async function columns(page: Page, on: string[]) {
  await page.locator('summary[aria-label="Columns"]').click();
  for (const label of on) await page.getByRole("checkbox", { name: label, exact: true }).check();
  await page.getByRole("button", { name: "Show columns" }).click();
}

test("the purchase order list shows the lines' cost centre in the Item cost center column", async ({ page }) => {
  test.setTimeout(240_000);
  const title = `E2E P266 ${Date.now().toString(36).slice(-5)} Desks`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill("1");
  await page.getByLabel("Line 1 unit price").fill("120");
  // The line's own cost centre: the first one Setup lists.
  const lineCc = page.getByLabel("Line 1 cost centre");
  const centre = (await lineCc.locator("option").filter({ hasNotText: "—" }).first().innerText()).trim();
  await lineCc.selectOption({ label: centre });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });

  await page.goto(`/purchases?view=all&q=${encodeURIComponent(title)}`);
  try {
    await columns(page, ["Item cost center"]);
    await expect(page.getByRole("columnheader", { name: "Item cost center" })).toBeVisible();
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: title }) });
    await expect(row).toContainText(centre);
  } finally {
    // A fresh page, so the Columns menu opens rather than closes.
    await page.reload();
    await page.locator('summary[aria-label="Columns"]').click();
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.getByRole("columnheader", { name: "Item cost center" })).toHaveCount(0);
  }
});
