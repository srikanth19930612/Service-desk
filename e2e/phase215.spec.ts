import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 215: a list's additional fields as columns and sorts: an additional field made in Setup
// shows in the problem list's column chooser and Table settings, and sorts the list
// (global setup removes the "E2E " records).

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("a problem's additional field is a column and a sort of the problem list", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const label = `E2E P215 ${run} Seats`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // An additional field for problems.
  await page.goto("/admin/record-fields/new?module=PROBLEM");
  await page.getByLabel("Label", { exact: true }).fill(label);
  await page.getByLabel("Type", { exact: true }).selectOption("NUMBER");
  await page.getByRole("button", { name: /create|save|add/i }).first().click();
  await expect(page).toHaveURL(/\/admin\/record-fields(\?|$)/, { timeout: 30_000 });

  // Two problems with different values.
  const make = async (title: string, seats: string) => {
    await page.goto("/problems/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel(label, { exact: true }).fill(seats);
    await page.getByRole("button", { name: "Create problem" }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  };
  const few = `E2E P215 ${run} Few`;
  const lots = `E2E P215 ${run} Lots`;
  await make(lots, "40");
  await make(few, "3");

  await page.goto(`/problems?view=all&layout=table&q=${encodeURIComponent(`E2E P215 ${run}`)}`);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Problem ID" }) });
  const titles = list.locator("tbody tr").getByRole("link", { name: /E2E P215/ });
  await expect(titles).toHaveText([few, lots]);

  // Sort by the field, most first.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Sort by column").selectOption({ label });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=cf\./);
  await expect(titles).toHaveText([lots, few]);

  // The field as a column.
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: label, exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(list.locator("thead")).toContainText(label, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(list.locator("tbody tr").filter({ hasText: lots })).toContainText("40");
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(list.locator("thead")).not.toContainText(label);
});
