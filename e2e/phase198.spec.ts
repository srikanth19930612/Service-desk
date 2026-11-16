// Phase 198: Add task from template on problems, changes and releases, as in the reference: from
// Actions, the templates offered for that kind of record (Select all too), Add task(s) with a
// message when none is ticked, the tasks back on the Tasks tab, and the task's page naming its
// template (global setup removes the "E2E " records and templates).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

async function taskTemplate(page: Page, name: string, title: string, module?: "CHANGE") {
  await page.goto("/admin/work-templates/task-new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Task title").fill(title);
  if (module) await page.locator(`input[name="modules"][value="${module}"]`).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name })).toBeVisible();
}

async function fromTemplate(page: Page) {
  await openActions(page);
  await page.locator('details[data-menu="actions"]').getByRole("link", { name: "Add task from template", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Add task from template" })).toBeVisible({ timeout: 30_000 });
}

test("problems, changes and releases add tasks from the templates offered for them", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const backup = `E2E P198 ${run} Backup`;
  const rollback = `E2E P198 ${run} Rollback`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  // One template for every module, one for changes only.
  await taskTemplate(page, backup, `E2E P198 ${run} Back up the data`);
  await taskTemplate(page, rollback, `E2E P198 ${run} Plan the rollback`, "CHANGE");

  // A problem: its templates, a refusal with nothing ticked, Select all, then one template.
  const problem = `E2E P198 ${run} Disks fill up`;
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill(problem);
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: problem })).toBeVisible({ timeout: 30_000 });
  await fromTemplate(page);
  await expect(page.getByLabel(`Use ${backup}`)).toBeVisible();
  await expect(page.getByLabel(`Use ${rollback}`)).toHaveCount(0);
  await page.getByRole("button", { name: "Add task(s)" }).click();
  await expect(page.getByText("Select at least one task template.")).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Select all task templates").check();
  await expect(page.getByLabel(`Use ${backup}`)).toBeChecked();
  await page.getByLabel("Select all task templates").uncheck();
  await expect(page.getByLabel(`Use ${backup}`)).not.toBeChecked();
  await page.getByLabel(`Use ${backup}`).check();
  await page.getByRole("button", { name: "Add task(s)" }).click();
  await expect(page).toHaveURL(/tab=tasks&added=1/, { timeout: 30_000 });
  await expect(page.getByText("1 task(s) added from templates.")).toBeVisible();
  // The task's page names its template.
  await page.getByRole("link", { name: `E2E P198 ${run} Back up the data` }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P198 ${run} Back up the data` })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("aside")).toContainText(new RegExp(`Task template:?\\s*${backup}`));

  // A change offers its own template too.
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P198 ${run} New switch`);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P198 ${run} New switch` })).toBeVisible({ timeout: 30_000 });
  await fromTemplate(page);
  await page.getByLabel(`Use ${rollback}`).check();
  await page.getByLabel(`Use ${backup}`).check();
  await page.getByRole("button", { name: "Add task(s)" }).click();
  await expect(page).toHaveURL(/tab=tasks&added=2/, { timeout: 30_000 });
  await expect(page.getByRole("link", { name: `E2E P198 ${run} Plan the rollback` })).toBeVisible();
  await expect(page.getByRole("link", { name: `E2E P198 ${run} Back up the data` })).toBeVisible();

  // A release does not offer the change-only template.
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P198 ${run} Directory upgrade`);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P198 ${run} Directory upgrade` })).toBeVisible({ timeout: 30_000 });
  await fromTemplate(page);
  await expect(page.getByLabel(`Use ${backup}`)).toBeVisible();
  await expect(page.getByLabel(`Use ${rollback}`)).toHaveCount(0);
});
