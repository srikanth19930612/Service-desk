import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 180: the purchase order list as the reference has it: its views, the List view with a
// column chooser and the Template view, search, table settings and custom views (global setup
// removes the "E2E " orders).

async function createOrder(page: Page, title: string, send: boolean) {
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill("2");
  await page.getByLabel("Line 1 unit price").fill("280");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  if (send) {
    await page.getByRole("button", { name: "Send for approval" }).click();
    await expect(page.getByText("Waiting for approval", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  }
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the purchase order list's views, List and Template views, table settings and custom views", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const desks = `E2E P180 ${run} Desks`;
  const chairs = `E2E P180 ${run} Chairs`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createOrder(page, desks, false);
  await createOrder(page, chairs, true);
  const search = encodeURIComponent(`E2E P180 ${run}`);

  // The list opens on the orders still going; the reference's views narrow it.
  await page.goto(`/purchases?q=${search}`);
  await expect(page.getByRole("heading", { level: 1, name: "Open purchase orders" })).toBeVisible();
  await expect(page.getByRole("link", { name: desks })).toBeVisible();
  await expect(page.getByRole("link", { name: chairs })).toBeVisible();
  await openDetails(menu(page, "views"));
  const views = page.getByRole("navigation", { name: "Purchase views" });
  for (const name of ["Overdue purchase orders", "Due in the next 7 days", "Invoice received purchase orders", "Payment done purchase orders", "All purchase orders"]) await expect(views.getByRole("link", { name, exact: true })).toBeVisible();
  await views.getByRole("link", { name: "Draft purchase orders", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Draft purchase orders" })).toBeVisible();
  await expect(page.getByRole("link", { name: desks })).toBeVisible();
  await expect(page.getByRole("link", { name: chairs })).toHaveCount(0);

  // The List view: the reference's six columns, then a person's own choice; the total with its tax.
  await page.goto(`/purchases?view=all&q=${search}`);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "PO #" }) });
  const head = list.locator("thead");
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  for (const name of ["Requested by", "Vendor", "Created date", "Required by", "Status", "Total cost"]) await expect(head).toContainText(name);
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: "Owner", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(head).toContainText("Owner", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(list.getByRole("row").filter({ hasText: chairs })).toContainText("Waiting for approval");
  await expect(list.getByRole("row").filter({ hasText: desks })).toContainText("560");

  // Table settings: name A to Z.
  await menu(page, "columns").locator(":scope > summary").click();
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Sort by column").selectOption({ label: "Name" });
  await page.getByLabel("Order", { exact: true }).selectOption("asc");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(list.locator("tbody tr").getByRole("link", { name: /E2E P180/ })).toHaveText([chairs, desks]);

  // The Template view: each order as a card, the settings kept.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Template view" }).click();
  await expect(page).toHaveURL(/layout=template/);
  await expect(page).toHaveURL(/sort=title/);
  await expect(page.getByRole("row").filter({ hasText: desks })).toContainText("Requested by");

  // A custom view: status is Draft.
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  await form.getByLabel("Column 1").selectOption({ label: "Status" });
  await form.getByLabel("Operator 1").selectOption({ label: "is" });
  await form.getByLabel("Values 1").selectOption({ label: "Draft" });
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=/);
  await expect(page.getByRole("heading", { level: 1, name: "Custom view" })).toBeVisible();
  await expect(page.getByRole("link", { name: desks })).toBeVisible();
  await expect(page.getByRole("link", { name: chairs })).toHaveCount(0);

  // The columns go back to the standard set.
  await page.goto(`/purchases?view=all&q=${search}`);
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).not.toContainText("Owner");
});
