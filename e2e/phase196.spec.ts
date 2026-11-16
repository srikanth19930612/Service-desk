// Phase 196: the purchase order list sorted as the reference's Table Settings offer it: its columns
// in the menu, total cost both ways in the List and Template views, paging in that order, and the
// Data Export of the view following the sort (global setup removes the "E2E " orders).
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

async function createOrder(page: Page, title: string, price: string) {
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill("1");
  await page.getByLabel("Line 1 unit price").fill(price);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

async function sortBy(page: Page, column: string, order: "Ascending" | "Descending") {
  await openDetails(menu(page, "table-settings"));
  await menu(page, "table-settings").getByLabel("Sort by column").selectOption({ label: column });
  await menu(page, "table-settings").getByLabel("Order").selectOption({ label: order });
  await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click();
}

test("the purchase order list sorts by the reference's columns, total cost included", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const prefix = `E2E P196 ${run}`;
  const [cheap, dear, middle] = [`${prefix} Cables`, `${prefix} Servers`, `${prefix} Monitors`];
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createOrder(page, cheap, "15");
  await createOrder(page, dear, "9000");
  await createOrder(page, middle, "300");
  const list = `/purchases?view=all&q=${encodeURIComponent(prefix)}`;
  const titles = (scope = page) => scope.getByRole("link").filter({ hasText: prefix }).allInnerTexts();

  // The reference's columns are offered.
  await page.goto(list);
  await openDetails(menu(page, "table-settings"));
  const options = await menu(page, "table-settings").getByLabel("Sort by column").locator("option").allInnerTexts();
  expect(options).toEqual(expect.arrayContaining(["Status", "Vendor", "Requested by", "Owner", "Total cost", "PO #", "Name", "Created date", "Required by"]));

  // Total cost, dearest first, then cheapest first; the choice stays in the address.
  await sortBy(page, "Total cost", "Descending");
  await expect(page).toHaveURL(/sort=total/);
  await expect.poll(() => titles()).toEqual([dear, middle, cheap]);
  await sortBy(page, "Total cost", "Ascending");
  await expect.poll(() => titles()).toEqual([cheap, middle, dear]);

  // The Template view keeps the sort.
  await page.goto(`${list}&sort=total&dir=desc&layout=template`);
  await expect.poll(() => titles()).toEqual([dear, middle, cheap]);

  // Paging goes through the sorted orders: ten to a page (the fewest) puts all three on page 1, so page 2 is empty.
  await page.goto(`${list}&sort=total&dir=asc&size=10&page=2`);
  await expect.poll(() => titles()).toEqual([]);

  // The Data Export of the current view follows it.
  await page.goto(`${list}&sort=total&dir=desc`);
  await openDetails(menu(page, "export"));
  const [download] = await Promise.all([page.waitForEvent("download"), menu(page, "export").getByRole("button", { name: "Export", exact: true }).click()]);
  const names = readFileSync((await download.path())!, "utf8")
    .split("\r\n")
    .map((l) => l.split(",")[1] ?? "")
    .filter((n) => n.startsWith(prefix));
  expect(names).toEqual([dear, middle, cheap]);
});
