// Phase 150: a project's resource timeline, as the reference's Resource Management: a row per
// member with their load, the tasks as bars, zooms, the Unassigned and Unscheduled toggles
// (global setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Days in the desk's time zone (the dev server's default).
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: process.env.APP_TIME_ZONE || "Asia/Kolkata" });

async function addTask(page: Page, title: string, opts: { starts?: string; due?: string; mine?: boolean } = {}) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await form.getByLabel("Title").fill(title);
  if (opts.due) await form.getByLabel("Due").fill(opts.due);
  if (opts.mine) await form.getByLabel("Owner").selectOption({ label: "E2E Admin" });
  if (opts.starts) {
    await form.locator("summary").filter({ hasText: "More details" }).click();
    await form.getByLabel("Starts").fill(opts.starts);
  }
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
}

test("the resource timeline shows each member's load and tasks", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P150 Network refresh");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P150 Network refresh/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];
  await page.goto(`${projectUrl}?tab=tasks`);
  // A week of work for the admin, one task for no one, one with no dates.
  await addTask(page, "E2E P150 Rack switches", { starts: inDays(0), due: inDays(7), mine: true });
  await addTask(page, "E2E P150 Order cables", { starts: inDays(1), due: inDays(3) });
  await addTask(page, "E2E P150 Label ports", { mine: true });

  await page.goto(`${projectUrl}?tab=resources`);
  const timeline = page.getByRole("group", { name: "Resource timeline" });
  const admin = timeline.getByRole("region", { name: /^E2E Admin: load / });
  await expect(admin).toBeVisible();
  await expect(page.getByRole("heading", { name: "Open work by person" })).toBeVisible();

  // Seven days: the admin's week of work shows as a bar and as load.
  const settings = page.getByRole("form", { name: "Resource settings" });
  await settings.getByLabel("Zoom").selectOption({ label: "Days" });
  await settings.getByLabel("Unassigned").check();
  await settings.getByLabel("Unscheduled").check();
  await settings.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/zoom=days/);
  await expect(admin).toHaveAccessibleName(/^E2E Admin: load (?!0\/)[\d.]+\/[\d.]+ h$/);
  await expect(admin.getByRole("link", { name: /^E2E P150 Rack switches, / })).toBeVisible();
  // Tasks with no dates are listed apart; the unassigned row counts its tasks.
  await expect(admin.getByText("Unscheduled:")).toBeVisible();
  await expect(admin.getByRole("link", { name: "E2E P150 Label ports" })).toBeVisible();
  const unassigned = timeline.getByRole("region", { name: /^Unassigned: load / });
  await expect(unassigned).toContainText("1 Unassigned");
  await expect(unassigned.getByRole("link", { name: /^E2E P150 Order cables, / })).toBeVisible();

  // Four weeks, then the next four.
  const period = page.getByRole("navigation", { name: "Resource period" });
  await settings.getByLabel("Zoom").selectOption({ label: "Weeks" });
  await settings.getByLabel("Bar colour").selectOption({ label: "Status" });
  await settings.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("region", { name: "Legend" })).toContainText("Bar colours (Status)");
  const weeks = (await period.getByRole("heading").textContent())!;
  await period.getByRole("link", { name: "Next period" }).click();
  await expect(period.getByRole("heading")).not.toHaveText(weeks);
  await expect(admin.getByRole("link", { name: /^E2E P150 Rack switches, / })).toHaveCount(0);
  await expect(unassigned).toBeVisible();
  await period.getByRole("link", { name: "Today" }).click();
  await expect(period.getByRole("heading")).toHaveText(weeks);
});
