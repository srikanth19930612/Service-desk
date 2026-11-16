import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 172: the change and release lists as the reference has them: its views, the List view
// with a column chooser, table settings (sort and rows per page), and Close on the list.

async function createChange(page: Page, title: string) {
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Workflow").selectOption({ label: "Standard change" });
  await page.getByRole("button", { name: "Create change" }).click();
  // The first save after the dev server recompiles can take longer than the usual wait.
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the change list's views, List view, table settings and Close", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const done = `E2E P172 ${run} Close me`;
  const later = `E2E P172 ${run} Still planning`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createChange(page, done);
  // A stage move's first run compiles on the dev server, which can take longer than the usual wait.
  await page.getByRole("button", { name: "Move to Implementation" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Implementation", { timeout: 30_000 });
  await page.getByRole("button", { name: "Move to Close" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Close", { timeout: 30_000 });
  await createChange(page, later);

  // The List view: the reference's columns, then a person's own choice of them.
  await page.goto(`/changes?view=all&q=${encodeURIComponent(`E2E P172 ${run}`)}`);
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List view" }).click();
  await expect(page).toHaveURL(/layout=table/);
  // The list table (the column chooser holds a table of its own).
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Change ID" }) });
  const head = list.locator("thead");
  // Start from the standard columns (a retry finds the first attempt's choice saved).
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).toContainText("Workflow");
  await expect(head).toContainText("Change owner");
  await expect(head).toContainText("Workflow");
  // Until the list shows them: Reset's reply remounts the chooser, which can undo a tick made before it lands.
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await menu(page, "columns").getByRole("checkbox", { name: "Workflow", exact: true }).uncheck({ timeout: 2_000 });
    await menu(page, "columns").getByRole("checkbox", { name: "Template", exact: true }).check({ timeout: 2_000 });
    await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
    await expect(head).toContainText("Template", { timeout: 3_000 });
    await expect(head).not.toContainText("Workflow", { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByRole("row").filter({ hasText: done })).toContainText("Close");

  // Table settings: title A to Z, ten to a page; the choice stays in the address. Saving the
  // columns refreshes the list, which can close a menu opened meanwhile, so open it until it stays.
  await menu(page, "columns").locator(":scope > summary").click();
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Sort by column").selectOption({ label: "Title" });
  await page.getByLabel("Order", { exact: true }).selectOption("asc");
  await page.getByLabel("Records per page").selectOption("10");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=title/);
  await expect(page).toHaveURL(/size=10/);
  await expect(page).toHaveURL(/layout=table/);
  const titles = list.locator("tbody tr").getByRole("link", { name: /E2E P172/ });
  await expect(titles).toHaveText([done, later]);

  // The reference's views: both changes are open and nobody owns them.
  await openDetails(page.locator('details[data-menu="views"]'));
  await page.getByRole("link", { name: "Unassigned changes" }).click();
  await expect(page.getByRole("heading", { name: "Unassigned changes" })).toBeVisible();
  await expect(list.locator("tbody tr")).toHaveCount(2);
  await expect(page).toHaveURL(/sort=title/);

  // Close on the list: Completed closes only the change in its Close stage and names the other.
  await page.getByRole("checkbox", { name: "Select all changes" }).check();
  await openDetails(menu(page, "close"));
  await menu(page, "close").getByLabel("Status comment").fill("Done on schedule");
  await menu(page, "close").getByLabel("Closure code").selectOption({ index: 1 });
  await menu(page, "close").getByRole("button", { name: "Close changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 change completed. 1 not:" })).toBeVisible();
  await expect(page.locator('[data-item="bulk-notes"]')).toContainText("it is not in its Close stage yet");
  await expect(list.locator("tbody tr")).toHaveCount(1);

  // Cancelled needs a reason, then closes from any stage.
  const all = page.getByRole("checkbox", { name: "Select all changes" });
  await expect(all).not.toBeChecked();
  await all.check();
  await expect(list.locator("tbody tr").getByRole("checkbox")).toBeChecked();
  await openDetails(menu(page, "close"));
  await menu(page, "close").getByLabel("Cancelled").check();
  await menu(page, "close").getByRole("button", { name: "Close changes" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Say why the changes are cancelled" })).toBeVisible();
  await openDetails(menu(page, "close"));
  await menu(page, "close").getByLabel("Cancelled").check();
  await menu(page, "close").getByLabel("Status comment").fill("No longer needed");
  await menu(page, "close").getByRole("button", { name: "Close changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 change cancelled." })).toBeVisible();
  await expect(list.locator("tbody")).toHaveText("No changes here.");

  // The columns go back to the standard set.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).toContainText("Workflow");

  // Releases: the List view with the reference's columns, and its views.
  await page.goto("/releases?layout=table&view=all");
  await expect(page.getByRole("columnheader", { name: "Release engineer" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Scheduled end" })).toBeVisible();
  await openDetails(page.locator('details[data-menu="views"]'));
  await page.getByRole("link", { name: "Unscheduled releases" }).click();
  await expect(page.getByRole("heading", { name: "Unscheduled releases" })).toBeVisible();
  await expect(page).toHaveURL(/layout=table/);
});
