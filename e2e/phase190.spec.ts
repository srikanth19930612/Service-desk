// Phase 190: a project's Trashed milestones, as the reference has them: Delete moves a milestone and
// its tasks to the trash (after asking); the Trashed milestones view lists them with when they went,
// narrowed by period, says the trash empties itself after 30 days, and restores them or deletes
// them for good (global setup removes the "E2E " projects).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: process.env.APP_TIME_ZONE || "Asia/Kolkata" });

test("a milestone goes to the trash with its tasks, comes back, and is deleted for good", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const racks = `E2E P190 ${run} Racks`;
  const cables = `E2E P190 ${run} Cables`;
  const fit = `E2E P190 ${run} Fit racks`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P190 ${run} Server room`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P190 ${run} Server room`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  // Two milestones, and a task under the first.
  await page.goto(`${projectUrl}?tab=plan`);
  for (const title of [racks, cables]) {
    await page.getByLabel("Milestone", { exact: true }).fill(title);
    await page.getByLabel("Due", { exact: true }).fill(inDays(5));
    await page.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible({ timeout: 15_000 });
  }
  await page.goto(`${projectUrl}?tab=tasks`);
  const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task", exact: true }) });
  await addForm.getByLabel("Title").fill(fit);
  await addForm.getByLabel("Milestone").selectOption({ label: racks });
  await addForm.getByRole("button", { name: "Add task", exact: true }).click();
  await expect(page.locator("summary").filter({ hasText: fit })).toBeVisible({ timeout: 15_000 });
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByRole("link", { name: fit, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: fit })).toBeVisible({ timeout: 30_000 });
  const taskPath = new URL(page.url()).pathname;

  // Delete on the Milestones tab asks, then moves it to the trash.
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.accept();
  });
  await page.goto(`${projectUrl}?tab=milestones`);
  const views = page.getByRole("navigation", { name: "Milestone views" });
  await expect(views.getByRole("link", { name: /^Trashed milestones 0$/ })).toBeVisible();
  await page.getByRole("row").filter({ hasText: racks }).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete selected milestones" }).click();
  await expect(page.getByText("1 milestone(s) moved to the trash.")).toBeVisible({ timeout: 15_000 });
  expect(dialogs.at(-1)).toMatch(/^Move the selected milestones and their tasks to the trash\?.*restored from Trashed milestones within 30 days\.$/);
  await expect(page.getByRole("link", { name: racks, exact: true })).toHaveCount(0);
  await expect(views.getByRole("link", { name: /^Trashed milestones 1$/ })).toBeVisible();
  // Its task is gone from the project with it.
  expect((await page.goto(taskPath))?.status()).toBe(404);

  // The trash: what went and when, by period, and that it empties itself.
  await page.goto(`${projectUrl}?tab=milestones&mview=trash`);
  await expect(page.getByText("Milestones in the trash will be deleted automatically after 30 days.")).toBeVisible();
  for (const name of ["Milestones", "Owned by", "Tasks", "Deleted time"]) await expect(page.getByRole("columnheader", { name, exact: true })).toBeVisible();
  const trashed = page.getByRole("row").filter({ hasText: racks });
  await expect(trashed.getByRole("cell").nth(3)).toHaveText("1");
  await expect(trashed.getByRole("cell").last()).not.toHaveText("—");
  const periods = page.getByRole("navigation", { name: "Deleted in" });
  await periods.getByRole("link", { name: "Last week" }).click();
  await expect(page.getByText("No milestones in the trash.")).toBeVisible();
  await periods.getByRole("link", { name: "Last 24 hours" }).click();
  await expect(trashed).toBeVisible();

  // Restore brings it back with its task.
  await trashed.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Restore selected milestones" }).click();
  await expect(page.getByText("1 milestone(s) restored.")).toBeVisible({ timeout: 15_000 });
  await expect(trashed).toHaveCount(0);
  await page.goto(taskPath);
  await expect(page.getByRole("heading", { level: 1, name: fit })).toBeVisible({ timeout: 30_000 });

  // Delete on the milestone's own page asks the same; then Delete in the trash removes it for good.
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByRole("link", { name: racks, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: racks })).toBeVisible({ timeout: 30_000 });
  // Phase 197: a header button, as in the reference.
  await page.getByRole("button", { name: "Delete milestone" }).click();
  await expect(page).toHaveURL(projectUrl, { timeout: 15_000 });
  expect(dialogs.at(-1)).toMatch(/^Move this milestone and its tasks to the trash\?/);
  await page.goto(`${projectUrl}?tab=milestones&mview=trash`);
  await page.getByRole("button", { name: "Delete selected milestones for good" }).click();
  await expect(page.getByText("Select at least one milestone.")).toBeVisible();
  await page.getByRole("row").filter({ hasText: racks }).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete selected milestones for good" }).click();
  await expect(page.getByText("1 milestone(s) deleted for good.")).toBeVisible({ timeout: 15_000 });
  expect(dialogs.at(-1)).toMatch(/for good, with their tasks, comments and files\? Time logged on their tasks stays on the project\. This cannot be undone\.$/);
  await expect(page.getByRole("row").filter({ hasText: racks })).toHaveCount(0);
  expect((await page.goto(taskPath))?.status()).toBe(404);
  // The other milestone was never touched.
  await page.goto(`${projectUrl}?tab=milestones`);
  await expect(page.getByRole("link", { name: cables, exact: true })).toBeVisible();
});
