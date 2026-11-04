// Phase 145: the project list's Gantt view, as in the reference: projects open to their
// milestones and those to their tasks, with the tasks filter, scheduled or actual time, zoom and
// the row menu (global setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function addTask(page: Page, title: string, opts: { milestone?: string; starts: string; due: string }) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await form.getByLabel("Title").fill(title);
  if (opts.milestone) await form.getByLabel("Milestone").selectOption({ label: opts.milestone });
  await form.getByLabel("Due").fill(opts.due);
  await form.locator("summary").filter({ hasText: "More details" }).click();
  await form.getByLabel("Starts").fill(opts.starts);
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
}

test("the Gantt view shows projects, milestones and tasks over time", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P145 Rollout");
  await page.getByLabel("Starts", { exact: true }).fill(inDays(2));
  await page.getByLabel("Ends", { exact: true }).fill(inDays(20));
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P145 Rollout/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];

  await page.goto(`${projectUrl}/milestones/new`);
  await page.getByLabel("Title").fill("E2E P145 Pilot");
  await page.getByLabel("Schedule start").fill(inDays(2));
  await page.getByLabel("Schedule end").fill(inDays(8));
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P145 Pilot/ })).toBeVisible();

  await page.goto(`${projectUrl}?tab=tasks`);
  await addTask(page, "E2E P145 Image laptops", { milestone: "E2E P145 Pilot", starts: inDays(3), due: inDays(5) });
  await addTask(page, "E2E P145 Order cables", { starts: inDays(-5), due: inDays(-2) });

  // From the list, the Gantt view narrowed to this project.
  await page.goto("/projects?view=all");
  await page.getByRole("link", { name: "Gantt view" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Project Gantt chart" })).toBeVisible();
  await page.locator("summary").filter({ hasText: "Select projects" }).click();
  await page.getByRole("group", { name: "Select projects" }).getByLabel(/E2E P145 Rollout/).check();
  await page.getByRole("button", { name: "Apply" }).click();
  const chart = page.getByRole("table", { name: "Project Gantt chart" });
  const row = (name: string) => chart.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(name) }) });
  await expect(row("E2E P145 Rollout")).toBeVisible();
  await expect(row("E2E P145 Rollout").getByRole("cell").nth(1)).toHaveText("18");
  await expect(row("E2E P145 Rollout").getByRole("link", { name: /E2E P145 Rollout, \d\d \w{3}, \d\d to/ })).toBeVisible();

  // Rows open one level at a time.
  await expect(row("E2E P145 Pilot")).toHaveCount(0);
  await page.getByRole("link", { name: "Expand E2E P145 Rollout" }).click();
  await expect(row("E2E P145 Pilot")).toBeVisible();
  await expect(row("E2E P145 Order cables")).toBeVisible();
  await expect(row("E2E P145 Image laptops")).toHaveCount(0);
  await page.getByRole("link", { name: "Expand E2E P145 Pilot" }).click();
  await expect(row("E2E P145 Image laptops")).toBeVisible();
  await expect(row("E2E P145 Image laptops").getByRole("link", { name: /^Task E2E P145 Image laptops, / })).toBeVisible();
  await expect(page.getByRole("link", { name: "Collapse E2E P145 Pilot" })).toHaveAttribute("aria-expanded", "true");

  // The tasks filter: only the overdue task stays.
  await page.getByLabel("Tasks shown").selectOption({ label: "Overdue tasks" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(row("E2E P145 Order cables")).toBeVisible();
  await expect(row("E2E P145 Image laptops")).toHaveCount(0);
  await page.getByLabel("Tasks shown").selectOption({ label: "All tasks" });

  // Scheduled and actual time, by week: two bars where both exist, "Not scheduled" where none.
  await page.locator("summary").filter({ hasText: "Default date range" }).click();
  await page.getByRole("radio", { name: "Both" }).check();
  await page.getByLabel("Zooming").selectOption({ label: "Weeks" });
  await page.getByLabel("Exclude holidays and weekends").check();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/basis=both/);
  await expect(chart.locator('thead div[title^="Week of "]').first()).toBeAttached();
  await expect(row("E2E P145 Rollout").locator('[data-bar="scheduled"]')).toHaveCount(1);
  await expect(row("E2E P145 Rollout")).toContainText("Not scheduled");
  await expect(page.getByLabel("Exclude holidays and weekends")).toBeChecked();

  // The row menu adds under a row or edits it.
  await page.locator("summary", { hasText: "Actions for E2E P145 Pilot" }).click();
  await page.getByRole("link", { name: "Edit milestone" }).click();
  await expect(page).toHaveURL(/\/milestones\/[^/]+\/edit$/);

  // The close button goes back to the list.
  await page.goto("/projects/gantt");
  await page.getByRole("link", { name: "Close the Gantt chart" }).click();
  await expect(page).toHaveURL(/\/projects$/);
});
