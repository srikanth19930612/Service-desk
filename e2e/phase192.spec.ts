// Phase 192: Trashed purchase orders, as the reference has them: Delete on the list and on an order's
// page (after asking) moves orders to the trash; Trashed purchase orders lists them with when they
// went, says it empties itself after 30 days, and restores them or deletes them for good (global
// setup removes the "E2E " orders).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

async function createOrder(page: Page, title: string) {
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill("2");
  await page.getByLabel("Line 1 unit price").fill("280");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  return new URL(page.url()).pathname;
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("purchase orders go to the trash, come back, and are deleted for good", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const desks = `E2E P192 ${run} Desks`;
  const chairs = `E2E P192 ${run} Chairs`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const desksPath = await createOrder(page, desks);
  const chairsPath = await createOrder(page, chairs);
  const search = encodeURIComponent(`E2E P192 ${run}`);
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.accept();
  });
  const row = (title: string) => page.getByRole("row").filter({ hasText: title });

  // Delete on the list asks, then the order leaves every view.
  await page.goto(`/purchases?view=all&q=${search}`);
  await row(desks).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete the selected purchase orders" }).click();
  await expect(page.getByText("1 purchase order(s) deleted.")).toBeVisible({ timeout: 15_000 });
  expect(dialogs.at(-1)).toBe("Are you sure you want to delete the selected purchase orders?");
  await expect(page.getByRole("link", { name: desks })).toHaveCount(0);
  await expect(page.getByRole("link", { name: chairs })).toBeVisible();
  expect((await page.goto(desksPath))?.status()).toBe(404);

  // The trash: when it went, and that it empties itself.
  await page.goto(`/purchases?view=all&q=${search}`);
  await openDetails(menu(page, "views"));
  await page.getByRole("navigation", { name: "Purchase views" }).getByRole("link", { name: "Trashed purchase orders", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trashed purchase orders" })).toBeVisible();
  await expect(page.getByText("Purchase orders in the trash will be deleted automatically after 30 days.")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Deleted time" })).toBeVisible();
  await expect(row(desks)).toBeVisible();
  await expect(row(chairs)).toHaveCount(0);
  await expect(row(desks).getByRole("cell").nth(3)).not.toHaveText("—");
  // Its page is gone, so the trash does not link to it.
  await expect(row(desks).getByRole("link")).toHaveCount(0);

  // Restore brings it back.
  await row(desks).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Restore the selected purchase orders" }).click();
  await expect(page.getByText("1 purchase order(s) restored.")).toBeVisible({ timeout: 15_000 });
  expect(dialogs.at(-1)).toBe("Are you sure you want to restore the selected purchase orders?");
  await page.goto(desksPath);
  await expect(page.getByRole("heading", { level: 1, name: desks })).toBeVisible({ timeout: 30_000 });

  // Delete on the order's page asks too; then Delete in the trash removes it for good.
  await page.goto(chairsPath);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/purchases$/, { timeout: 15_000 });
  expect(dialogs.at(-1)).toMatch(/^Are you sure you want to delete this purchase order\? It goes to the trash/);
  await page.goto(`/purchases?view=trash&q=${search}`);
  await page.getByRole("button", { name: "Delete the selected purchase orders for good" }).click();
  await expect(page.getByText("Select at least one purchase order to delete.")).toBeVisible();
  await row(chairs).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete the selected purchase orders for good" }).click();
  await expect(page.getByText("1 purchase order(s) deleted for good.")).toBeVisible({ timeout: 15_000 });
  expect(dialogs.at(-1)).toMatch(/for good, with their lines, approvals, invoices, payments and notes\? Assets received on them stay\. This cannot be undone\.$/);
  await expect(row(chairs)).toHaveCount(0);
  expect((await page.goto(chairsPath))?.status()).toBe(404);
});
