import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 228: the request list's sorts that Phase 213 found nothing behind (Editor, Last updated by,
// Maintenance, Project ID, Total cost), here Total cost from a worklog's other charges.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the request list sorts by the total cost of its worklogs, none last", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const cheap = `E2E P228 ${run} Cheap`;
  const dear = `E2E P228 ${run} Dear`;
  const none = `E2E P228 ${run} Unlogged`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const log = async (url: string, charges: string) => {
    await page.goto(`${url}?tab=worklogs`);
    await page.getByLabel("Hours", { exact: true }).fill("1");
    await page.getByLabel("Other charges").fill(charges);
    await page.getByRole("button", { name: "Log time" }).click();
    await expect(page.getByText("Time logged.")).toBeVisible({ timeout: 15_000 });
  };
  await log(await newRequest(page, cheap), "15");
  await log(await newRequest(page, dear), "400");
  await newRequest(page, none);

  await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P228 ${run}`)}`);
  const subjects = page.locator("tbody tr").getByRole("link", { name: /E2E P228/ });
  await expect(subjects).toHaveCount(3, { timeout: 30_000 });

  // The new sorts are offered; Total cost most first, the request without worklogs last.
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  for (const label of ["Editor", "Last updated by", "Maintenance", "Project ID", "Total cost"]) await expect(page.getByLabel("Sort by column").locator("option", { hasText: label })).toHaveCount(1);
  await page.getByLabel("Sort by column").selectOption({ label: "Total cost" });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=totalCost/);
  await expect(subjects).toHaveText([dear, cheap, none]);

  // Least first: still last without worklogs.
  await openDetails(menu(page, "table-settings"));
  await page.getByLabel("Order", { exact: true }).selectOption("asc");
  await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/dir=asc/);
  await expect(subjects).toHaveText([cheap, dear, none]);
});
