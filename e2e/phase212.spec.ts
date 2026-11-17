import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 212: a custom view on a change stage's own dates (the reference's UAT Details): a change
// without a UAT schedule has no UAT scheduled start (global setup removes the "E2E " records).

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("a change custom view filters on the UAT stage's scheduled start", async ({ page }) => {
  test.setTimeout(180_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P212 ${run} No UAT yet`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });

  const applyView = async (operator: string) => {
    await page.goto(`/changes?view=all&q=${encodeURIComponent(`E2E P212 ${run}`)}`);
    await expect(page.getByRole("link", { name: title })).toBeVisible();
    await openDetails(menu(page, "custom-view"));
    const form = page.getByRole("form", { name: "New custom view" });
    for (const name of ["Next review on", "UAT actual end", "Release actual start"]) await expect(form.getByLabel("Column 1").locator("option", { hasText: name })).toHaveCount(1);
    await form.getByLabel("Column 1").selectOption({ label: "UAT scheduled start" });
    await form.getByLabel("Operator 1").selectOption({ label: operator });
    await form.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/cv=/);
    await expect(page.getByRole("heading", { level: 1, name: "Custom view" })).toBeVisible();
  };

  // No UAT schedule: its scheduled start is empty, and it is not "not empty".
  await applyView("is empty");
  await expect(page.getByRole("link", { name: title })).toBeVisible();
  await applyView("is not empty");
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
});
