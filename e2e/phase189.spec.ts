// Phase 189: the project Trash as the reference has it: when each project was deleted, the note that
// the trash empties itself after 30 days, and Delete for good on the selected projects, after asking
// (global setup removes the "E2E " projects).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the project trash deletes the selected projects for good", async ({ page }) => {
  test.setTimeout(180_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P189 ${run} Old office move`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(title) })).toBeVisible({ timeout: 30_000 });
  const projectPath = new URL(page.url()).pathname;

  // To the trash first.
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.accept();
  });
  await page.goto(`/projects?view=all&q=${encodeURIComponent(`E2E P189 ${run}`)}`);
  const row = page.getByRole("row").filter({ hasText: title });
  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("1 project(s) deleted.")).toBeVisible({ timeout: 15_000 });

  // The trash says when, and that it empties itself.
  await page.goto(`/projects?view=trash&q=${encodeURIComponent(`E2E P189 ${run}`)}`);
  await expect(page.getByText("Projects in the trash will be deleted automatically after 30 days.")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Deleted time" })).toBeVisible();
  const trashed = page.getByRole("row").filter({ hasText: title });
  await expect(trashed.getByRole("cell").last()).not.toHaveText("—");
  // Phase 193: its page is gone while it is in the trash, so neither layout links to it.
  await expect(trashed.getByRole("link")).toHaveCount(0);
  await page.goto(`/projects?view=trash&layout=table&q=${encodeURIComponent(`E2E P189 ${run}`)}`);
  await expect(trashed).toContainText(title);
  await expect(trashed.getByRole("link")).toHaveCount(0);

  // Delete for good: nothing selected, then the project, after asking.
  await page.getByRole("button", { name: "Delete the selected projects for good" }).click();
  await expect(page.getByText("Select at least one project to delete.")).toBeVisible();
  await trashed.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete the selected projects for good" }).click();
  await expect(page.getByText("1 project(s) deleted for good.")).toBeVisible({ timeout: 15_000 });
  expect(dialogs.at(-1)).toMatch(/for good, with their milestones, tasks, files and the time logged on them\? This cannot be undone\./);
  await expect(page.getByRole("row").filter({ hasText: title })).toHaveCount(0);
  // Gone, not hidden.
  const res = await page.goto(projectPath);
  expect(res?.status()).toBe(404);
});
