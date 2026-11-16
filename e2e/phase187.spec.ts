// Phase 187: a task's page as the reference has it: the side panel (task template, priority, task
// type, progress, task order, % completed, worklog timer, the associated record and milestone)
// and the fuller details; the project Tasks tab's List view gets a Task template column (global
// setup removes the "E2E " projects, requests and task templates).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);
const row = (page: Page, label: string) => page.locator("aside").locator("div.grid").filter({ has: page.getByText(label, { exact: true }) });

test("a project task's page shows its template, progress, order and associations", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const template = `E2E P187 ${run} Backup`;
  const title = `E2E P187 ${run} Back up the data`;
  const milestone = `E2E P187 ${run} Cutover`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto("/admin/work-templates/task-new");
  await page.getByLabel("Name", { exact: true }).fill(template);
  await page.getByLabel("Task title").fill(title);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: template })).toBeVisible({ timeout: 15_000 });

  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P187 ${run} Data centre move`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P187 ${run} Data centre move`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByLabel("Milestone", { exact: true }).fill(milestone);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await page.getByRole("link", { name: milestone, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: milestone })).toBeVisible({ timeout: 30_000 });
  const milestoneId = page.url().split("?")[0].split("/").pop();

  // Added from the template, inside the milestone.
  await page.goto(`${projectUrl}/tasks/from-template?milestone=${milestoneId}`);
  await page.getByLabel(`Use ${template}`).check();
  await page.getByRole("button", { name: "Add task(s)" }).click();
  await expect(page).toHaveURL(/tab=tasks&added=1/, { timeout: 30_000 });
  await page.getByRole("link", { name: title, exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });

  await expect(row(page, "Task template")).toContainText(template);
  await expect(row(page, "Progress")).toContainText("No due date set");
  await expect(row(page, "Task order")).toContainText("1");
  await expect(row(page, "% completed")).toContainText("0%");
  await expect(row(page, "Worklog timer")).toContainText("Not running");
  // A project task's scheduled end is its due day: it has no separate Due by.
  await expect(row(page, "Due by")).toHaveCount(0);
  await expect(row(page, "Associated project").getByRole("link", { name: `E2E P187 ${run} Data centre move` })).toHaveAttribute("href", new URL(projectUrl).pathname);
  await expect(row(page, "Associated milestone").getByRole("link", { name: milestone })).toHaveAttribute("href", `${new URL(projectUrl).pathname}/milestones/${milestoneId}`);
  // The fuller Task Details.
  const details = page.locator("dl").first();
  for (const label of ["Status", "Additional cost", "Task type", "Notify before scheduled start", "Notify before scheduled end", "Estimated effort"]) await expect(details).toContainText(label);
  await expect(details.locator("div").filter({ hasText: "Notify before scheduled start" })).toContainText("Never");

  // A running timer shows in the panel.
  await page.getByRole("button", { name: "Start timer" }).click();
  await expect(row(page, "Worklog timer")).toContainText("Running since", { timeout: 15_000 });
  await page.getByRole("button", { name: "Stop timer" }).click();
  await expect(row(page, "Worklog timer")).toContainText("Not running", { timeout: 15_000 });

  // The List view's Task template column.
  await page.goto(`${projectUrl}?tab=tasks&layout=table`);
  const head = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Title" }) }).locator("thead");
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: "Task template", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(head).toContainText("Task template", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByRole("row").filter({ hasText: title })).toContainText(template);
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).not.toContainText("Task template");
});

test("a request task's page names its request", async ({ page }) => {
  test.setTimeout(120_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(`E2E P187 ${run} Printer jam`);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P187 ${run} Printer jam` })).toBeVisible({ timeout: 30_000 });
  const requestPath = new URL(page.url()).pathname;
  await page.goto(`${requestPath}?tab=tasks`);
  // The add form (an added task brings its own form with a Title).
  const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task", exact: true }) });
  for (const t of ["Order toner", "Clear the tray"]) {
    await addForm.getByLabel("Title").fill(`E2E P187 ${run} ${t}`);
    await addForm.getByRole("button", { name: "Add task", exact: true }).click();
    await expect(page.getByRole("link", { name: `E2E P187 ${run} ${t}` })).toBeVisible({ timeout: 15_000 });
  }
  await page.getByRole("link", { name: `E2E P187 ${run} Clear the tray` }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P187 ${run} Clear the tray` })).toBeVisible({ timeout: 30_000 });
  await expect(row(page, "Associated request").getByRole("link", { name: `E2E P187 ${run} Printer jam` })).toHaveAttribute("href", requestPath);
  await expect(row(page, "Task order")).toContainText("2");
  await expect(row(page, "Task template")).toContainText("—");
  await expect(row(page, "Progress")).toContainText("No due date set");
  // A request task always lists its Due by, "—" when it has none.
  await expect(row(page, "Due by")).toContainText("—");
});
