import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 208: the change list sorted by the reference's columns (here Stage, worked out per change,
// in both layouts and both ways) and its other columns (Approval status, Retrospective, Next
// review on and the UAT stage's dates) in the List view (global setup removes the "E2E " records).

async function createChange(page: Page, title: string) {
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Workflow").selectOption({ label: "Standard change" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the change list sorts by stage and shows the reference's other columns", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const moved = `E2E P208 ${run} Moved on`;
  const waiting = `E2E P208 ${run} Waiting`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createChange(page, moved);
  await page.getByRole("button", { name: "Move to Implementation" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Implementation", { timeout: 30_000 });
  // Created last, so the newest first order alone would put it on top.
  await createChange(page, waiting);

  await page.goto(`/changes?view=all&layout=table&q=${encodeURIComponent(`E2E P208 ${run}`)}`);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Change ID" }) });
  const titles = list.locator("tbody tr").getByRole("link", { name: /E2E P208/ });
  await expect(titles).toHaveText([waiting, moved]);

  // Table settings: Stage, latest stage first, then the other way.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByLabel("Sort by column").locator("option", { hasText: "UAT scheduled start" })).toHaveCount(1);
  await expect(page.getByLabel("Sort by column").locator("option", { hasText: "Next review on" })).toHaveCount(1);
  await page.getByLabel("Sort by column").selectOption({ label: "Stage" });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=stage/);
  await expect(titles).toHaveText([moved, waiting]);
  await page.goto(page.url().replace("dir=desc", "dir=asc"));
  await expect(titles).toHaveText([waiting, moved]);

  // The Template view keeps the sort.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Template view" }).click();
  await expect(page).toHaveURL(/sort=stage/);
  await expect(page.getByRole("link", { name: /E2E P208/ })).toHaveText([waiting, moved]);

  // The reference's other columns.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List view" }).click();
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    for (const name of ["Approval status", "Retrospective", "Next review on", "UAT scheduled start"]) await menu(page, "columns").getByRole("checkbox", { name, exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(list.locator("thead")).toContainText("UAT scheduled start", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  const row = list.locator("tbody tr").filter({ hasText: waiting });
  await expect(row).toContainText("Not approved");
  await expect(row).toContainText("No");
  // Put the person's columns back as they were.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(list.locator("thead")).not.toContainText("UAT scheduled start");
});
