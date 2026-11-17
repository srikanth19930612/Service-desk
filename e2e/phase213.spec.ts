import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 213: the request list's Table settings, as the reference has them: sort by a column
// either way (the address keeps it, with the list's other choices), an older sort still read,
// rows per page, and the refresh frequency (global setup removes the "E2E " records).

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("the request list sorts by a column and keeps its refresh frequency", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const alpha = `E2E P213 ${run} Alpha printer`;
  const bravo = `E2E P213 ${run} Bravo laptop`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await newRequest(page, alpha);
  await newRequest(page, bravo);

  // Newest first, the list's own order; the Site column rides along through Table settings.
  await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P213 ${run}`)}&col=requester&col=site`);
  const subjects = page.locator("tbody tr").getByRole("link", { name: /E2E P213/ });
  await expect(subjects).toHaveText([bravo, alpha]);

  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  for (const label of ["Requester name", "Technician", "Service category", "SLA", "Response due date"]) await expect(page.getByLabel("Sort by column").locator("option", { hasText: label })).toHaveCount(1);
  await page.getByLabel("Sort by column").selectOption({ label: "Subject" });
  await page.getByLabel("Order", { exact: true }).selectOption("asc");
  await page.getByLabel("Records per page").selectOption("10");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=subject&dir=asc/);
  await expect(page).toHaveURL(/size=10/);
  await expect(page).toHaveURL(/col=site/);
  await expect(subjects).toHaveText([alpha, bravo]);
  await page.goto(page.url().replace("dir=asc", "dir=desc"));
  await expect(subjects).toHaveText([bravo, alpha]);

  // An older link's sort is still read: oldest first.
  await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P213 ${run}`)}&sort=oldest`);
  await expect(subjects).toHaveText([alpha, bravo]);

  // The refresh frequency is kept for the person, then turned off again.
  const setRefresh = async (label: string, message: string) => {
    await openDetails(menu(page, "table-settings"));
    await menu(page, "table-settings").getByLabel("Refresh frequency").selectOption({ label });
    await menu(page, "table-settings").getByRole("button", { name: "Save", exact: true }).click();
    await expect(menu(page, "table-settings").getByText(message)).toBeVisible({ timeout: 15_000 });
  };
  await setRefresh("5 minutes", "Refreshes every 5 minutes.");
  await page.reload();
  await openDetails(menu(page, "table-settings"));
  await expect(menu(page, "table-settings").getByLabel("Refresh frequency")).toHaveValue("5");
  await setRefresh("Never", "Refresh turned off.");
});
