import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 233: the request list's Data export (CSV) as the reference has it: all data, all data from
// the current view, or the selected requests, which is offered once some are ticked.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page) => page.locator('details[data-menu="export"]');

async function exportAs(page: Page, choice: string) {
  await expect(async () => {
    await openDetails(menu(page));
    await expect(menu(page).getByRole("radio", { name: choice })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await menu(page).getByRole("radio", { name: choice }).check();
  const [download] = await Promise.all([page.waitForEvent("download"), menu(page).getByRole("link", { name: "Export" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^requests-\d{4}-\d{2}-\d{2}\.csv$/);
  return readFile(await download.path(), "utf8");
}

test("the request list exports the current view, all data or the selected requests", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const first = `E2E P233 ${run} First`;
  const second = `E2E P233 ${run} Second`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await newRequest(page, first);
  await newRequest(page, second);

  await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P233 ${run}`)}`);
  const subjects = page.locator("tbody tr").getByRole("link", { name: /E2E P233/ });
  await expect(subjects).toHaveCount(2, { timeout: 30_000 });

  // Nothing ticked: the selected requests are not offered; the current view is the default.
  await openDetails(menu(page));
  await expect(menu(page).getByText("Data export (CSV)")).toBeVisible();
  await expect(menu(page).getByRole("radio", { name: "Selected data from the current view" })).toBeDisabled();
  await expect(menu(page).getByRole("radio", { name: "All data from the current view" })).toBeChecked();
  const view = await exportAs(page, "All data from the current view");
  expect(view).toContain(first);
  expect(view).toContain(second);
  expect(view.trim().split(/\r?\n/)).toHaveLength(3);

  // One ticked: only it.
  await page.locator("tbody tr").first().getByRole("checkbox").check();
  const ticked = (await subjects.first().textContent())!;
  await openDetails(menu(page));
  await expect(menu(page).getByRole("radio", { name: /Selected data from the current view/ })).toBeEnabled();
  await expect(menu(page)).toContainText("(1)");
  const selected = await exportAs(page, "Selected data from the current view");
  expect(selected).toContain(ticked);
  expect(selected).not.toContain(ticked === first ? second : first);
  expect(selected.trim().split(/\r?\n/)).toHaveLength(2);

  // All data: beyond the search.
  const all = await exportAs(page, "All data (up to 10,000 records)");
  expect(all).toContain(first);
  expect(all.trim().split(/\r?\n/).length).toBeGreaterThan(3);
});
