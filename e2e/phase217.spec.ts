import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 217: a project's Tasks tab sorts by task template (left out in Phase 182) and offers the task
// module's additional fields as List view columns and sorts (global setup removes the "E2E " field
// and project afterwards).

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the Tasks tab sorts by a task's additional field and shows it as a column", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const label = `E2E P217 ${run} Crew`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/record-fields/new?module=TASK");
  await page.getByLabel("Label", { exact: true }).fill(label);
  await page.getByRole("button", { name: /create|save|add/i }).first().click();
  await expect(page).toHaveURL(/\/admin\/record-fields(\?|$)/, { timeout: 30_000 });

  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P217 ${run} Refit`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P217/ })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  // Two tasks: the first added has the later crew name.
  await page.goto(`${projectUrl}?tab=tasks`);
  for (const [title, crew] of [
    [`E2E P217 ${run} Paint`, "Zulu"],
    [`E2E P217 ${run} Wire`, "Alpha"],
  ]) {
    const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task", exact: true }) });
    await addForm.getByLabel("Title").fill(title);
    await addForm.getByLabel(label).fill(crew);
    await addForm.getByRole("button", { name: "Add task", exact: true }).click();
    await expect(page.getByRole("link", { name: title })).toBeVisible({ timeout: 15_000 });
  }

  await page.goto(`${projectUrl}?tab=tasks&layout=table`);
  // The project page has other tables: the tasks' is the one holding them.
  const table = page.locator("table").filter({ has: page.getByRole("link", { name: /E2E P217/ }) });
  const rows = table.locator("tbody tr").getByRole("link", { name: /E2E P217/ });
  await expect(rows).toHaveText([`E2E P217 ${run} Paint`, `E2E P217 ${run} Wire`]);

  // Table settings offers the task template and the field; sorted by the field, A to Z.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column").locator("option", { hasText: "Task template" })).toHaveCount(1, { timeout: 2_000 });
    await page.getByLabel("Sort by column").selectOption({ label }, { timeout: 2_000 });
    await page.getByLabel("Order", { exact: true }).selectOption("asc", { timeout: 2_000 });
    await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click({ timeout: 2_000 });
    await expect(page).toHaveURL(/sort=cf\./, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(rows).toHaveText([`E2E P217 ${run} Wire`, `E2E P217 ${run} Paint`]);

  // The field as a column.
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: label, exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(table.locator("thead")).toContainText(label, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(table.locator("tbody tr").filter({ hasText: "Paint" })).toContainText("Zulu");
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(table.locator("thead")).not.toContainText(label);
});
