// Phase 148: a project's Summary tab and the side panel's progress, my tasks and association
// counts, as in the reference (global setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Days in the desk's time zone (the dev server's default), as the side panel counts them.
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: process.env.APP_TIME_ZONE || "Asia/Kolkata" });

async function addTask(page: Page, title: string, opts: { starts: string; due: string; mine?: boolean; done?: boolean }) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill(opts.due);
  if (opts.mine) await form.getByLabel("Owner").selectOption({ label: "E2E Admin" });
  await form.locator("summary").filter({ hasText: "More details" }).click();
  await form.getByLabel("Starts").fill(opts.starts);
  if (opts.done) await form.getByLabel("Done (%)").fill("100");
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
}

async function addMilestone(page: Page, title: string, due: string) {
  await page.getByLabel("Milestone", { exact: true }).fill(title);
  await page.getByLabel("Due", { exact: true }).fill(due);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
}

test("the Summary tab and side panel tell how the project stands", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P148 Lab refit");
  await page.getByLabel("Starts", { exact: true }).fill(inDays(-5));
  await page.getByLabel("Ends", { exact: true }).fill(inDays(10));
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P148 Lab refit/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];

  await page.goto(`${projectUrl}?tab=plan`);
  await addMilestone(page, "E2E P148 Strip out", inDays(-1));
  await addMilestone(page, "E2E P148 Fit benches", inDays(5));
  await page.goto(`${projectUrl}?tab=tasks`);
  await addTask(page, "E2E P148 Order benches", { starts: inDays(-4), due: inDays(-2), mine: true });
  await addTask(page, "E2E P148 Book electrician", { starts: inDays(1), due: inDays(3) });
  await addTask(page, "E2E P148 Measure the room", { starts: inDays(-4), due: inDays(3), mine: true, done: true });

  await page.getByRole("link", { name: "Summary", exact: true }).click();
  await expect(page).toHaveURL(/tab=summary/);
  const chart = (name: string) => page.getByRole("img", { name });
  await expect(chart("Tasks by due date: On track 1, Overdue 1")).toBeVisible();
  await expect(chart("Milestones by due date: On track 1, Overdue 1")).toBeVisible();
  await expect(chart("Tasks completed: Completed on time 1")).toBeVisible();
  await expect(chart("Tasks by status: Open 2, Completed 1")).toBeVisible();
  await expect(chart("Milestones by status: Open 2")).toBeVisible();
  await expect(page.getByText("No completed milestones.")).toBeVisible();
  // Each part is named with its count beside the colour.
  const byDue = page.getByRole("heading", { name: "Tasks by due date" }).locator("..");
  await expect(byDue.getByRole("listitem").filter({ hasText: "Overdue" })).toContainText("1 (50%)");

  // The side panel: schedule, milestone and task counts, my tasks, associations.
  const panel = page.locator("aside");
  await expect(panel.getByText("10 days ahead")).toBeVisible();
  await expect(panel.getByText("0/2 (0% completed)")).toBeVisible();
  await expect(panel.getByText("1/3 (33% completed)")).toBeVisible();
  const myTasks = panel.locator("details").filter({ has: page.locator("summary", { hasText: "My tasks" }) });
  for (const [label, n] of [
    ["Total", "2"],
    ["Pending", "1"],
    ["Completed", "1"],
  ]) {
    await expect(myTasks.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) })).toContainText(n);
  }
  await expect(panel.getByRole("listitem").filter({ hasText: "Requests" })).toContainText("0");
  await panel.getByRole("link", { name: "Changes caused by the project" }).click();
  await expect(page).toHaveURL(/tab=associations/);
});
