import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 227: a project custom view on % completed and actual hours, worked out as the project list
// shows them (global setup removes the "E2E " projects).

async function createProject(page: Page, title: string, percent: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  if (percent) await page.getByLabel("% completed", { exact: true }).fill(percent);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(title) })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("a project custom view on % completed, then on actual hours being empty", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const nearly = `E2E P227 ${run} Nearly done`;
  const fresh = `E2E P227 ${run} Just started`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createProject(page, nearly, "85");
  await createProject(page, fresh, "10");

  await page.goto(`/projects?view=all&q=${encodeURIComponent(`E2E P227 ${run}`)}`);
  await expect(page.getByRole("link", { name: nearly })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: fresh })).toBeVisible();

  // % completed over 50: the nearly done one.
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  await form.getByLabel("Column 1").selectOption({ label: "% completed" });
  await expect(form.getByLabel("Operator 1").locator("option", { hasText: "is empty" })).toHaveCount(0);
  await form.getByLabel("Operator 1").selectOption({ label: "greater than" });
  await form.getByLabel("Value 1").fill("50");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=/);
  await expect(page.getByRole("link", { name: nearly })).toBeVisible();
  await expect(page.getByRole("link", { name: fresh })).toHaveCount(0);

  // Actual hours: nothing is logged on either, so both are empty.
  await openDetails(menu(page, "custom-view"));
  await form.getByLabel("Column 1").selectOption({ label: "Actual hours" });
  await form.getByLabel("Operator 1").selectOption({ label: "is empty" });
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: nearly })).toBeVisible();
  await expect(page.getByRole("link", { name: fresh })).toBeVisible();
});
