import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 209: the release list sorted by the reference's columns (here Stage, worked out per release,
// in both layouts and both ways) and its other columns (Linked release, Tasks, Last updated time)
// in the List view (global setup removes the "E2E " records).

async function createRelease(page: Page, title: string) {
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the release list sorts by stage and shows the reference's other columns", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const moved = `E2E P209 ${run} Moved on`;
  const waiting = `E2E P209 ${run} Waiting`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const movedUrl = await createRelease(page, moved);
  const movedNumber = movedUrl.match(/(\d+)$/)![1];
  await page.getByRole("button", { name: "Move to Planning" }).click();
  await expect(page.getByText("Moved to the next stage.")).toBeVisible({ timeout: 30_000 });
  // Created last, so the newest first order alone would put it on top; it is part of the first.
  const waitingUrl = await createRelease(page, waiting);
  await page.goto(`${waitingUrl}?tab=sub`);
  await page.getByLabel("Parent release number").fill(movedNumber);
  await page.getByRole("button", { name: "Set parent" }).click();
  await expect(page.getByText("Parent release set.")).toBeVisible();

  await page.goto(`/releases?view=all&layout=table&q=${encodeURIComponent(`E2E P209 ${run}`)}`);
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Release ID" }) });
  const titles = list.locator("tbody tr").getByRole("link", { name: /E2E P209/ });
  await expect(titles).toHaveText([waiting, moved]);

  // Table settings: Stage, latest stage first, then the other way.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  for (const label of ["Release engineer", "Risk", "Closure code"]) await expect(page.getByLabel("Sort by column").locator("option", { hasText: label })).toHaveCount(1);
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
  await expect(page.getByRole("link", { name: /E2E P209/ })).toHaveText([waiting, moved]);

  // The reference's other columns.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List view" }).click();
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    for (const name of ["Linked release", "Tasks", "Last updated time"]) await menu(page, "columns").getByRole("checkbox", { name, exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(list.locator("thead")).toContainText("Linked release", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(list.locator("tbody tr").filter({ hasText: waiting })).toContainText(new RegExp(`Linked to \\S*${movedNumber}`));
  await expect(list.locator("tbody tr").filter({ hasText: moved })).toContainText("1 release linked");
  await expect(list.locator("tbody tr").filter({ hasText: moved }).getByTitle("No tasks")).toBeVisible();
  // Put the person's columns back as they were.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(list.locator("thead")).not.toContainText("Linked release");
});
