// Phase 235: a project's Tasks tab gets the reference's Worklog timer column and sort: who is timing
// each task, worded for the viewer, and the tasks sorted by it (global setup removes "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("a project's Tasks tab shows and sorts by who is timing each task", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const [timed, idle] = ["Timed", "Idle"].map((t) => `E2E P235 ${run} ${t}`);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P235 ${run} Office move`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P235 ${run} Office move`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  await page.goto(`${projectUrl}?tab=tasks`);
  for (const title of [idle, timed]) {
    await page.getByLabel("Quick add a task").fill(title);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible({ timeout: 15_000 });
  }

  // Time one of them from its own page.
  await page.getByRole("link", { name: timed, exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: timed })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Start timer" }).click();
  await expect(page.getByRole("button", { name: "Stop timer" })).toBeVisible({ timeout: 15_000 });

  // The List view's Worklog timer column, off by default.
  await page.goto(`${projectUrl}?tab=tasks&layout=table`);
  const head = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Title" }) }).locator("thead");
  await expect(head).not.toContainText("Worklog timer");
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: "Worklog timer", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(head).toContainText("Worklog timer", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  const rowOf = (title: string) => page.getByRole("row").filter({ has: page.getByRole("link", { name: title, exact: true }) });
  await expect(rowOf(timed).getByRole("img", { name: "I am working on this task" })).toBeVisible();
  await expect(rowOf(idle).getByRole("img")).toHaveCount(0);

  // Sorted by it, most first: the timed task, then the other.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Sort by column").selectOption({ label: "Worklog timer" });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=worklogTimer/);
  await expect(page.locator("tbody tr").getByRole("link", { name: /E2E P235/ })).toHaveText([timed, idle]);
});
