// Phase 182: a project's Tasks tab as the reference has it: Quick add, the views, Assign milestone,
// Pick up, Assign owner, Close and Delete on the selected tasks, the List view with its column
// chooser, Table settings, and the layouts keeping the view (global setup removes the "E2E "
// projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the Tasks tab: quick add, views, bulk actions, List view, table settings and layouts", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const [paint, wire, clean] = ["Paint", "Wire", "Clean"].map((t) => `E2E P182 ${run} ${t}`);
  const racks = `E2E P182 ${run} Racks`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P182 ${run} Office move`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P182 ${run} Office move`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByLabel("Milestone", { exact: true }).fill(racks);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: racks, exact: true })).toBeVisible({ timeout: 15_000 });

  // Quick add: a title only.
  await page.goto(`${projectUrl}?tab=tasks`);
  for (const title of [paint, wire, clean]) {
    await page.getByLabel("Quick add a task").fill(title);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible({ timeout: 15_000 });
  }
  const views = page.getByRole("navigation", { name: "Task views" });
  await expect(views.getByRole("link", { name: /^All tasks 3$/ })).toHaveAttribute("aria-current", "page");
  await expect(views.getByRole("link", { name: /^My tasks 0$/ })).toBeVisible();
  const select = (title: string) => page.getByRole("checkbox", { name: `Select ${title}`, exact: true }).check();

  // Assign milestone: two tasks to the milestone, then that milestone's view.
  await select(paint);
  await select(wire);
  await page.locator("summary").filter({ hasText: "Assign milestone" }).click();
  await page.getByLabel("Move to milestone").selectOption({ label: racks });
  await page.getByRole("button", { name: "Move the selected tasks" }).click();
  await expect(page.getByText("2 task(s) moved.")).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Tasks of").selectOption({ label: racks });
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(page).toHaveURL(/view=m%3A/);
  await expect(page.getByRole("link", { name: paint, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: clean, exact: true })).toHaveCount(0);

  // Pick up one, give another to its owner, close the first.
  await page.goto(`${projectUrl}?tab=tasks`);
  await select(paint);
  await page.getByRole("button", { name: "Pick up selected tasks" }).click();
  await expect(page.getByText("1 task(s) picked up.")).toBeVisible({ timeout: 15_000 });
  await expect(views.getByRole("link", { name: /^My tasks 1$/ })).toBeVisible();
  await select(wire);
  await page.locator("summary").filter({ hasText: "Assign owner" }).click();
  await page.getByLabel("New owner").selectOption({ label: "E2E Admin" });
  await page.getByRole("button", { name: "Assign the selected tasks" }).click();
  await expect(page.getByText("1 task(s) assigned.")).toBeVisible({ timeout: 15_000 });
  await select(paint);
  await page.getByRole("button", { name: "Close selected tasks" }).click();
  await expect(page.getByText("1 task(s) closed.")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("summary").filter({ hasText: paint })).toContainText("100%");
  await views.getByRole("link", { name: /^My completed tasks 1$/ }).click();
  await expect(page.getByRole("link", { name: paint, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: wire, exact: true })).toHaveCount(0);
  await views.getByRole("link", { name: /^My pending tasks 1$/ }).click();
  await expect(page.getByRole("link", { name: wire, exact: true })).toBeVisible();

  // The List view keeps the view; its columns are each person's own.
  await page.getByRole("navigation", { name: "Task layout" }).getByRole("link", { name: "List view" }).click();
  await expect(page).toHaveURL(/layout=table/);
  await expect(page).toHaveURL(/view=mine_pending/);
  await page.goto(`${projectUrl}?tab=tasks&layout=table`);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Title" }) });
  const head = list.locator("thead");
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  for (const name of ["Status", "Priority", "Owner"]) await expect(head).toContainText(name);
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: "Milestone", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(head).toContainText("Milestone", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(list.getByRole("row").filter({ hasText: wire })).toContainText(racks);
  await expect(list.getByRole("row").filter({ hasText: paint })).toContainText("Completed");

  // Table settings: by title, A to Z; the Template view keeps it.
  await menu(page, "columns").locator(":scope > summary").click();
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Sort by column").selectOption({ label: "Title" });
  await page.getByLabel("Order", { exact: true }).selectOption("asc");
  await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(list.locator("tbody tr").getByRole("link", { name: /E2E P182/ })).toHaveText([clean, paint, wire]);
  await page.getByRole("navigation", { name: "Task layout" }).getByRole("link", { name: "Template view" }).click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(page.locator("summary").getByRole("link", { name: /E2E P182/ })).toHaveText([clean, paint, wire]);

  // Delete asks first.
  page.on("dialog", (d) => d.accept());
  await select(clean);
  await page.getByRole("button", { name: "Delete selected tasks" }).click();
  await expect(page.getByText("1 task(s) deleted.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: clean, exact: true })).toHaveCount(0);

  // The board is the third layout.
  await page.getByRole("navigation", { name: "Task layout" }).getByRole("link", { name: "Board" }).click();
  await expect(page).toHaveURL(/layout=board/);
  await expect(page.getByRole("form", { name: "Board settings" })).toBeVisible();

  // The columns go back to the standard set.
  await page.goto(`${projectUrl}?tab=tasks&layout=table`);
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).not.toContainText("Milestone");
});
