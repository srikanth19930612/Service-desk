// Phase 191: a project's Milestones tab as the reference has it: the List view's column chooser
// (Created by and Milestone order among its columns), Table settings sorting both layouts, the
// milestone order's arrows only in that order, and paging (global setup removes the "E2E " projects).
import { DateTime } from "luxon";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: process.env.APP_TIME_ZONE || "Asia/Kolkata" });

test("the Milestones tab: columns, table settings and paging", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const [bravo, alpha, charlie] = ["Bravo", "Alpha", "Charlie"].map((t) => `E2E P191 ${run} ${t}`);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P191 ${run} Office move`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P191 ${run} Office move`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  await page.goto(`${projectUrl}?tab=plan`);
  for (const [title, due] of [
    [bravo, 5],
    [alpha, 10],
    [charlie, 2],
  ] as const) {
    await page.getByLabel("Milestone", { exact: true }).fill(title);
    await page.getByLabel("Due", { exact: true }).fill(inDays(due));
    await page.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible({ timeout: 15_000 });
  }
  const rows = page.locator("tbody tr").getByRole("link", { name: new RegExp(`^E2E P191 ${run}`) });

  // The List view: Title, Status and Priority always, then the person's columns.
  await page.goto(`${projectUrl}?tab=milestones&mlayout=table`);
  const head = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Title" }) }).locator("thead");
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  for (const name of ["Title", "Status", "Priority", "Owned by", "Schedule end", "Tasks"]) await expect(head.getByRole("columnheader", { name, exact: true })).toBeVisible();
  await expect(page.getByText("1 - 3 of 3")).toBeVisible();
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: "Actual end", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("checkbox", { name: "Created by", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("checkbox", { name: "Milestone order", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    // All three: Reset's reply remounts the chooser, which can undo a tick made before it lands.
    for (const name of ["Actual end", "Created by", "Milestone order"]) await expect(head.getByRole("columnheader", { name, exact: true })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(head).toContainText("Created by");
  const alphaRow = page.getByRole("row").filter({ hasText: alpha });
  await expect(alphaRow).toContainText("E2E Admin");
  await expect(alphaRow.getByRole("cell").last()).toHaveText("2");
  // Closing records the moment; Actual end shows its day in the viewer's time zone.
  await alphaRow.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Close selected milestones" }).click();
  await expect(page.getByText("1 milestone(s) closed.")).toBeVisible({ timeout: 15_000 });
  await expect(alphaRow).toContainText(DateTime.now().setZone(process.env.APP_TIME_ZONE || "Asia/Kolkata").toFormat("d LLL yyyy"));

  // Table settings: by title, A to Z, in the List view and the Template view alike.
  await menu(page, "columns").locator(":scope > summary").click();
  // Opened, filled and applied in one go, again if a late refresh closes the menu (seen on the
  // production build, 2026-11-17).
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await page.getByLabel("Sort by column").selectOption({ label: "Title" }, { timeout: 2_000 });
    await page.getByLabel("Order", { exact: true }).selectOption("asc", { timeout: 2_000 });
    await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click({ timeout: 2_000 });
    await expect(page).toHaveURL(/msort=title/, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(rows).toHaveText([alpha, bravo, charlie]);
  await page.getByRole("navigation", { name: "Milestone layout" }).getByRole("link", { name: "Template view" }).click();
  await expect(page).toHaveURL(/msort=title/);
  await expect(rows).toHaveText([alpha, bravo, charlie]);
  // Sorted, the milestone order cannot be moved from here.
  await expect(page.getByRole("button", { name: /^Move .* (up|down)$/ })).toHaveCount(0);

  // By schedule end, latest first.
  // After the layout change the menu closer can shut the menu just reopened: open, fill and apply in one go.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await page.getByLabel("Sort by column").selectOption({ label: "Schedule end" }, { timeout: 2_000 });
    await page.getByLabel("Order", { exact: true }).selectOption("desc", { timeout: 2_000 });
    await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click({ timeout: 2_000 });
    await expect(page).toHaveURL(/msort=scheduleEnd/, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(rows).toHaveText([alpha, bravo, charlie]);
  await page.goto(`${projectUrl}?tab=milestones&msort=scheduleEnd&mdir=asc`);
  await expect(rows).toHaveText([charlie, bravo, alpha]);

  // Back in the milestone order the arrows return.
  await page.goto(`${projectUrl}?tab=milestones`);
  await expect(rows).toHaveText([bravo, alpha, charlie]);
  await expect(page.getByRole("button", { name: `Move ${alpha} up` })).toBeVisible();

  // The columns go back to the standard set.
  await page.goto(`${projectUrl}?tab=milestones&mlayout=table`);
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).not.toContainText("Created by");
});
