// Phase 178: a project page's header as the reference has it: Close and Reopen, the view icons,
// Previous and Next, and the Actions menu with Add task from template (global setup removes the
// "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

async function createProject(page: Page, title: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(title) })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

test("the project header: views, previous and next, actions, task templates, close and reopen", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A task template for projects (every module).
  await page.goto("/admin/work-templates/task-new");
  await page.getByLabel("Name", { exact: true }).fill(`E2E P178 ${run} Backup`);
  await page.getByLabel("Task title").fill(`E2E P178 ${run} Back up the data`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: `E2E P178 ${run} Backup` })).toBeVisible();

  const alpha = await createProject(page, `E2E P178 ${run} Alpha`);
  const beta = await createProject(page, `E2E P178 ${run} Beta`);

  // Previous and Next: from the newer project to the older one and back.
  await page.getByRole("link", { name: "Next project" }).click();
  await expect(page).toHaveURL(alpha);
  await page.getByRole("link", { name: "Previous project" }).click();
  await expect(page).toHaveURL(beta);

  // The view icons.
  const views = page.getByRole("navigation", { name: "Project views" });
  await expect(views.getByRole("link", { name: "Gantt view" })).toHaveAttribute("href", /\/projects\/gantt\?project=/);
  await expect(views.getByRole("link", { name: "Task dependency" })).toHaveAttribute("href", /\/dependencies$/);
  await views.getByRole("link", { name: "Kanban view" }).click();
  await expect(page).toHaveURL(/tab=tasks&layout=board/);
  await views.getByRole("link", { name: "Resource management" }).click();
  await expect(page).toHaveURL(/tab=resources/);

  // The Actions menu, then Add task from template.
  const actions = page.locator('details[data-menu="actions"]');
  await openDetails(actions);
  for (const name of ["Add milestone", "Add task", "Add comment", "Copy project", "Copy as project template"]) await expect(actions.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(actions.getByRole("link", { name: "Copy as project template" })).toHaveAttribute("href", /\/copy#as-template$/);
  await actions.getByRole("link", { name: "Add task from template" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Add task from template" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Add task(s)" }).click();
  await expect(page.getByText("Select at least one task template.")).toBeVisible();
  await page.getByLabel(`Use E2E P178 ${run} Backup`).check();
  await page.getByRole("button", { name: "Add task(s)" }).click();
  await expect(page).toHaveURL(/tab=tasks&added=1/, { timeout: 30_000 });
  await expect(page.getByText("1 task(s) added from templates.")).toBeVisible();
  await expect(page.getByRole("link", { name: `E2E P178 ${run} Back up the data` })).toBeVisible();

  // Close asks first, then the project is Closed; Reopen brings it back.
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reopen", exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("complementary").getByText("Closed", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Reopen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Close", exact: true })).toBeVisible({ timeout: 15_000 });
});
