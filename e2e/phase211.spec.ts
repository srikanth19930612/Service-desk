import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 211: the project list sorted by the reference's columns (here % completed, worked out per
// project, in both layouts and both ways) and its Actual cost and Actual hours columns in the List
// view (global setup removes the "E2E " projects).

async function createProject(page: Page, title: string, percent: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("% completed", { exact: true }).fill(percent);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the project list sorts by % completed and shows actual cost and hours", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const ahead = `E2E P211 ${run} Ahead`;
  const behind = `E2E P211 ${run} Behind`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createProject(page, ahead, "75");
  // Created last, so the view's own order (newest first, neither has a schedule end) puts it on top.
  await createProject(page, behind, "20");

  await page.goto(`/projects?view=all&layout=table&q=${encodeURIComponent(`E2E P211 ${run}`)}`);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Project ID" }) });
  const titles = list.locator("tbody tr").getByRole("link", { name: /E2E P211/ });
  await expect(titles).toHaveText([behind, ahead]);

  // Table settings: % completed, most done first, then the other way.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  for (const label of ["Project manager", "Actual hours", "Actual cost", "Created by", "Status"]) await expect(page.getByLabel("Sort by column").locator("option", { hasText: label })).toHaveCount(1);
  await page.getByLabel("Sort by column").selectOption({ label: "% completed" });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=percent/);
  await expect(titles).toHaveText([ahead, behind]);
  await page.goto(page.url().replace("dir=desc", "dir=asc"));
  await expect(titles).toHaveText([behind, ahead]);

  // The Template view keeps the sort.
  await page.goto(page.url().replace("dir=asc", "dir=desc"));
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Template view" }).click();
  await expect(page).toHaveURL(/sort=percent/);
  await expect(page.getByRole("link", { name: /E2E P211/ })).toHaveText([ahead, behind]);

  // The reference's Actual cost and Actual hours: nothing logged yet.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List view" }).click();
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    for (const name of ["% completed", "Actual cost", "Actual hours"]) await menu(page, "columns").getByRole("checkbox", { name, exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(list.locator("thead")).toContainText("Actual hours", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  const row = list.locator("tbody tr").filter({ hasText: ahead });
  await expect(row).toContainText("75%");
  await expect(row.getByRole("cell", { name: "—", exact: true })).not.toHaveCount(0);
  // Put the person's columns back as they were.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(list.locator("thead")).not.toContainText("Actual hours");
});
