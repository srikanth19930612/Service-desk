import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 210: the problem list sorted by the reference's columns (here Status, worked out per
// problem by the words the list shows, in both layouts and both ways) and its Changes, Requests and
// Tasks columns in the List view (global setup removes the "E2E " records).

async function createProblem(page: Page, title: string) {
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  return new URL(page.url()).pathname;
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the problem list sorts by status and shows the reference's other columns", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const parked = `E2E P210 ${run} Parked`;
  const fresh = `E2E P210 ${run} Fresh`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const parkedUrl = await createProblem(page, parked);
  await page.goto(`${parkedUrl}?tab=solution`);
  await page.getByLabel("Status").selectOption("PENDING");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible({ timeout: 15_000 });
  // Created last, so the newest first order alone puts it on top.
  await createProblem(page, fresh);

  await page.goto(`/problems?view=all&layout=table&q=${encodeURIComponent(`E2E P210 ${run}`)}`);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Problem ID" }) });
  const titles = list.locator("tbody tr").getByRole("link", { name: /E2E P210/ });
  await expect(titles).toHaveText([fresh, parked]);

  // Table settings: Status, Pending before Open, then the other way.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  for (const label of ["Technician", "Life cycle", "Approval status"]) await expect(page.getByLabel("Sort by column").locator("option", { hasText: label })).toHaveCount(1);
  await page.getByLabel("Sort by column").selectOption({ label: "Status" });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=status/);
  await expect(titles).toHaveText([parked, fresh]);
  await page.goto(page.url().replace("dir=desc", "dir=asc"));
  await expect(titles).toHaveText([fresh, parked]);

  // The Template view keeps the sort.
  await page.goto(page.url().replace("dir=asc", "dir=desc"));
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Template view" }).click();
  await expect(page).toHaveURL(/sort=status/);
  await expect(page.getByRole("link", { name: /E2E P210/ })).toHaveText([parked, fresh]);

  // The reference's Changes, Requests and Tasks columns.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List view" }).click();
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    for (const name of ["Changes", "Requests", "Tasks"]) await menu(page, "columns").getByRole("checkbox", { name, exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(list.locator("thead")).toContainText("Requests", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  const row = list.locator("tbody tr").filter({ hasText: fresh });
  // Nothing linked yet: none of either, and no tasks.
  await expect(row.getByRole("cell", { name: "0", exact: true })).toHaveCount(2);
  await expect(row.getByTitle("No tasks")).toBeVisible();
  // Put the person's columns back as they were.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(list.locator("thead")).not.toContainText("Requests");
});
