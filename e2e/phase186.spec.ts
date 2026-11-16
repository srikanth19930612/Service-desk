// Phase 186: a project template's Members, Settings, task owners and task dependencies, and the
// project made from it (global setup removes the "E2E " projects and templates).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { pickTemplate, signIn } from "./helpers";

test("a project template's members, settings, owners and dependencies carry into its projects", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const name = `E2E P186 ${run} Cutover`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A new template: tasks and which waits on which; a loop is refused.
  await page.goto("/admin/operations-templates/project-new");
  await page.getByLabel("Template name").fill(name);
  await page.getByLabel("Tasks", { exact: true }).fill("Plan cutover; ; 0; 2; 4\nRun cutover; ; 2; 1; 6");
  await page.getByLabel("Task dependencies").fill("Run cutover; Plan cutover\nPlan cutover; Run cutover");
  await expect(page.getByText("Members and settings can be added once the template is saved.")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("These tasks would wait on each other: Plan cutover, Run cutover.")).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Task dependencies").fill("Run cutover; Plan cutover");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 15_000 });
  const templateUrl = page.url().split("?")[0];

  // A task's owner must be a member: add one, then name them.
  await page.getByLabel("Tasks", { exact: true }).fill(`Plan cutover; ; 0; 2; 4; ${E2E_TECH_EMAIL}\nRun cutover; ; 2; 1; 6`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(`"${E2E_TECH_EMAIL}" is not a member of this template`)).toBeVisible({ timeout: 15_000 });
  await page.goto(templateUrl);
  await page.getByRole("combobox", { name: "Person" }).fill("E2E Tech");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByRole("button", { name: "Add or change member" }).click();
  const row = page.getByRole("row").filter({ hasText: "E2E Tech" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  for (const col of ["Name", "Role", "Email"]) await expect(page.getByRole("columnheader", { name: col, exact: true })).toBeVisible();
  await expect(row).toContainText(E2E_TECH_EMAIL);
  await page.getByLabel("Tasks", { exact: true }).fill(`Plan cutover; ; 0; 2; 4; ${E2E_TECH_EMAIL}\nRun cutover; ; 2; 1; 6`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/operations-templates$/, { timeout: 15_000 });

  // Settings save at once.
  await page.goto(templateUrl);
  await expect(page.getByLabel("Tasks", { exact: true })).toHaveValue(`Plan cutover; ; 0; 2; 4; ${E2E_TECH_EMAIL}\nRun cutover; ; 2; 1; 6`);
  await expect(page.getByLabel("Task dependencies")).toHaveValue("Run cutover; Plan cutover");
  const effort = page.getByRole("switch", { name: "Aggregate estimated effort" });
  await expect(effort).toHaveAttribute("aria-checked", "false");
  await effort.click();
  await expect(effort).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });

  // The template's Task Dependency view.
  await page.getByRole("link", { name: "Task dependency" }).click();
  await expect(page.getByRole("img", { name: `Task dependency diagram of the template ${name}` })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("list", { name: "Task dependencies" })).toContainText("Run cutover waits on Plan cutover");

  // A project made from the template.
  await page.goto("/projects/new");
  await pickTemplate(page, name);
  await expect(page.getByText(/2 task\(s\) are added, dated from the start date you enter\. 1 member\(s\) join the project in their roles/)).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill(`E2E P186 ${run} Data centre cutover`);
  await page.getByLabel("Starts", { exact: true }).fill(new Date().toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P186 ${run} Data centre cutover`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  await page.goto(`${projectUrl}?tab=members`);
  await expect(page.getByRole("row").filter({ hasText: "E2E Tech" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "E2E Admin" })).toContainText("Project manager");
  await page.goto(`${projectUrl}?tab=settings`);
  await expect(page.getByRole("switch", { name: "Aggregate estimated effort" })).toHaveAttribute("aria-checked", "true");
  await page.goto(`${projectUrl}/dependencies`);
  await expect(page.getByRole("list", { name: "Task dependencies" })).toContainText("Run cutover waits on Plan cutover");
  // The owner the template named, a member of the project now.
  await page.goto(`${projectUrl}?tab=tasks`);
  await page.getByRole("link", { name: "Plan cutover", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: /Plan cutover/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("E2E Tech").first()).toBeVisible();
});
