// Phase 184: a milestone's page as the reference has it: Previous and Next in the milestone order,
// the Actions menu's Add task, Add task from template and Add comment for that milestone, and the
// side panel's progress, the person's own tasks and the associated project and release (global
// setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: process.env.APP_TIME_ZONE || "Asia/Kolkata" });

async function addMilestone(page: Page, title: string, due: string) {
  await page.getByLabel("Milestone", { exact: true }).fill(title);
  await page.getByLabel("Due", { exact: true }).fill(due);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible({ timeout: 15_000 });
}

test("a milestone's page: previous and next, its actions, and its side panel", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const [plan, build, test3] = ["Plan", "Build", "Test"].map((t) => `E2E P184 ${run} ${t}`);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P184 ${run} Office move`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P184 ${run} Office move`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  await page.goto(`${projectUrl}?tab=plan`);
  await addMilestone(page, plan, inDays(-3));
  await addMilestone(page, build, inDays(10));
  await addMilestone(page, test3, inDays(20));

  // Previous and Next follow the milestone order.
  await page.getByRole("link", { name: build, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: build })).toBeVisible({ timeout: 30_000 });
  const buildUrl = page.url().split("?")[0];
  await page.getByRole("link", { name: "Previous milestone" }).click();
  await expect(page.getByRole("heading", { level: 1, name: plan })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: "Previous milestone" })).toHaveCount(0);
  // The first one is three days late.
  await expect(page.locator("aside")).toContainText("3 days delay");
  await page.getByRole("link", { name: "Next milestone" }).click();
  await expect(page.getByRole("heading", { level: 1, name: build })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Next milestone" }).click();
  await expect(page.getByRole("heading", { level: 1, name: test3 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: "Next milestone" })).toHaveCount(0);

  // The side panel: on schedule, the person's own tasks, the project, no release yet.
  await page.goto(buildUrl);
  const aside = page.locator("aside");
  await expect(aside).toContainText("On schedule");
  for (const text of ["My tasks", "Pending", "Completed", "Associated project", "Associated release"]) await expect(aside).toContainText(text);
  await expect(aside.getByRole("link", { name: `E2E P184 ${run} Office move` })).toBeVisible();

  // Add task: the project's task form, with this milestone chosen.
  await openActions(page);
  await page.getByRole("link", { name: "Add task", exact: true }).click();
  await expect(page).toHaveURL(/tab=tasks/);
  const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task", exact: true }) });
  await expect(addForm.getByLabel("Milestone")).toHaveValue(new RegExp(".+"));
  await expect(addForm.getByLabel("Milestone").locator("option:checked")).toHaveText(build);
  await addForm.getByLabel("Title").fill(`E2E P184 ${run} Order desks`);
  await addForm.getByRole("button", { name: "Add task", exact: true }).click();
  await expect(page.getByText("Task added.")).toBeVisible({ timeout: 15_000 });
  await page.goto(`${buildUrl}?tab=tasks`);
  await expect(page.getByRole("cell", { name: `E2E P184 ${run} Order desks` })).toBeVisible();

  // Add task from template: this milestone chosen there too.
  await page.goto(buildUrl);
  await openActions(page);
  await page.getByRole("link", { name: "Add task from template" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Add task from template" })).toBeVisible({ timeout: 30_000 });
  const milestone = page.getByLabel("Milestone");
  if (await milestone.count()) await expect(milestone.locator("option:checked")).toHaveText(build);

  // Add comment: the milestone's Comments tab.
  await page.goto(buildUrl);
  await openActions(page);
  await page.getByRole("link", { name: "Add comment" }).click();
  await expect(page).toHaveURL(/tab=comments/);
});
