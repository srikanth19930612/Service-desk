import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 175: the project list as the reference has it: its views, a List view with a column
// chooser, table settings, custom views, and the trash with Restore (global setup removes the
// "E2E " projects).

async function createProject(page: Page, title: string, status: string, code: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Status", { exact: true }).selectOption({ label: status });
  await page.getByLabel("Project code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Create project" }).click();
  // The first save after the dev server recompiles can take longer than the usual wait.
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the project list's views, List view, table settings, custom views and trash", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const hall = `E2E P175 ${run} Data hall`;
  const badge = `E2E P175 ${run} Badge rollout`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createProject(page, hall, "Open", `DH-${run}`);
  await createProject(page, badge, "On hold", `BR-${run}`);
  const search = encodeURIComponent(`E2E P175 ${run}`);
  const card = (title: string) => page.getByRole("row").filter({ hasText: title });

  // The list opens on the projects still going; On hold projects holds the paused one only.
  await page.goto(`/projects?q=${search}`);
  await expect(page.getByRole("heading", { level: 1, name: "Pending projects" })).toBeVisible();
  await expect(page.getByRole("link", { name: hall })).toBeVisible();
  await expect(page.getByRole("link", { name: badge })).toBeVisible();
  await expect(card(badge)).toContainText(`BR-${run}`);
  await openDetails(menu(page, "views"));
  const views = page.getByRole("navigation", { name: "Project views" });
  for (const name of ["All projects", "Canceled projects", "Completed projects", "Open projects", "My projects", "Trash"]) await expect(views.getByRole("link", { name, exact: true })).toBeVisible();
  await views.getByRole("link", { name: "On hold projects", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "On hold projects" })).toBeVisible();
  await expect(page.getByRole("link", { name: badge })).toBeVisible();
  await expect(page.getByRole("link", { name: hall })).toHaveCount(0);

  // The List view: the reference's four columns, then a person's own choice.
  await page.goto(`/projects?view=all&q=${search}`);
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List view" }).click();
  await expect(page).toHaveURL(/layout=table/);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Project ID" }) });
  const head = list.locator("thead");
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  for (const name of ["Status", "Priority", "Project manager", "Project code"]) await expect(head).toContainText(name);
  // Reset refreshes the list, which can close the menu or undo a tick made meanwhile: repeat until it holds.
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: "Schedule end", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(head).toContainText("Schedule end", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(list.getByRole("row").filter({ hasText: badge })).toContainText("On hold");

  // Table settings: title Z to A; the choice stays in the address with the layout.
  await menu(page, "columns").locator(":scope > summary").click();
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Sort by column").selectOption({ label: "Title" });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(page).toHaveURL(/layout=table/);
  await expect(list.locator("tbody tr").getByRole("link", { name: /E2E P175/ })).toHaveText([hall, badge]);

  // Project feeds open and close over the list without losing its layout or order.
  await page.getByRole("link", { name: "Project feeds" }).click();
  await expect(page.getByRole("complementary", { name: "Project feeds" })).toBeVisible();
  await expect(page).toHaveURL(/layout=table/);
  await page.getByRole("link", { name: "Close project feeds" }).click();
  await expect(page.getByRole("complementary", { name: "Project feeds" })).toHaveCount(0);
  await expect(page).toHaveURL(/sort=title/);

  // A custom view: status is On hold, with the project's own statuses offered.
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  await expect(form.getByLabel("Column 1").locator("option", { hasText: "Known error" })).toHaveCount(0);
  await form.getByLabel("Column 1").selectOption({ label: "Status" });
  await form.getByLabel("Operator 1").selectOption({ label: "is" });
  await form.getByLabel("Values 1").selectOption({ label: "On hold" });
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=/);
  await expect(page.getByRole("heading", { level: 1, name: "Custom view" })).toBeVisible();
  await expect(page.getByRole("link", { name: badge })).toBeVisible();
  await expect(page.getByRole("link", { name: hall })).toHaveCount(0);
  await expect(page).toHaveURL(/layout=table/);

  // The columns go back to the standard set.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).not.toContainText("Schedule end");

  // Delete moves a project to the trash; Restore brings it back.
  page.on("dialog", (d) => d.accept());
  await page.goto(`/projects?view=all&q=${search}`);
  await card(hall).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("1 project(s) deleted.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: hall })).toHaveCount(0);
  await openDetails(menu(page, "views"));
  await views.getByRole("link", { name: "Trash", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trash" })).toBeVisible();
  await expect(page.getByRole("link", { name: "New project" })).toHaveCount(0);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText("Select at least one project to restore.")).toBeVisible();
  await card(hall).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText("1 project(s) restored.")).toBeVisible({ timeout: 15_000 });
  await page.goto(`/projects?view=open&q=${search}`);
  await expect(page.getByRole("link", { name: hall })).toBeVisible();
});
