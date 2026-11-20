import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 229: the request list's other columns, as the reference's column chooser offers them: here
// Total cost (from a worklog), Created by and Approval status, chosen in the Columns menu.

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

test("the request list shows the reference's other columns chosen in the Columns menu", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const subject = `E2E P229 ${run} Logged`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, subject);
  await page.goto(`${url}?tab=worklogs`);
  await page.getByLabel("Hours", { exact: true }).fill("1");
  await page.getByLabel("Other charges").fill("40");
  await page.getByRole("button", { name: "Log time" }).click();
  await expect(page.getByText("Time logged.")).toBeVisible({ timeout: 15_000 });

  await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P229 ${run}`)}`);
  const row = page.locator("tbody tr").filter({ has: page.getByRole("link", { name: subject }) });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await expect(page.getByRole("columnheader", { name: "Total cost" })).toHaveCount(0);

  // The chooser offers them, off by default; ticked, they show after the list's own columns.
  await expect(async () => {
    await openDetails(menu(page, "columns"));
    await expect(menu(page, "columns").getByRole("checkbox", { name: "Total cost" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  for (const label of ["Response due date", "Created by", "Department", "Service category", "Approval status", "Editor", "Last updated by", "Project ID", "Linked requests"]) {
    await expect(menu(page, "columns").getByRole("checkbox", { name: label, exact: true })).not.toBeChecked();
  }
  for (const label of ["Total cost", "Created by", "Approval status"]) await menu(page, "columns").getByRole("checkbox", { name: label, exact: true }).check();
  await menu(page, "columns").getByRole("button", { name: "Show columns" }).click();
  await expect(page).toHaveURL(/col=totalCost/);

  const heads = page.locator("thead tr").first().locator("th");
  const texts = (await heads.allTextContents()).map((t) => t.trim());
  const at = (label: string) => texts.indexOf(label);
  expect(at("Created by")).toBeGreaterThan(at("Created"));
  expect(at("Approval status")).toBeGreaterThan(at("Created by"));
  expect(at("Total cost")).toBeGreaterThan(at("Approval status"));
  const cells = row.locator("td");
  await expect(cells.nth(at("Total cost"))).toHaveText(/40\.00/);
  await expect(cells.nth(at("Approval status"))).toHaveText("—");
  await expect(cells.nth(at("Created by"))).not.toHaveText("—");
});
