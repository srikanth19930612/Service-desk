// Phase 86: the audit log's filters, day grouping and CSV export.
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the audit log filters by text and time, groups by day and exports", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/audit-log");
  const form = page.getByRole("form", { name: "Filter the audit log" });
  await form.getByLabel("Filter by operation, record or person").fill("E2E Admin");
  await form.getByLabel("Time range").selectOption({ label: "Today" });
  await form.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/q=E2E\+Admin/);
  await expect(page).toHaveURL(/range=today/);
  // Today's entries sit under one day heading, and every row is the admin's.
  await expect(page.locator("tr[data-day]")).toHaveCount(1);
  const who = page.locator("tbody tr:not([data-day]) td:nth-child(2)");
  await expect(who.first()).toContainText("E2E Admin");

  // Nothing matches a range far in the past.
  await form.getByLabel("Time range").selectOption({ label: "Custom range" });
  await form.getByLabel("From").fill("2000-01-01");
  await form.getByLabel("To").fill("2000-01-02");
  await form.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByText("No entries match.")).toBeVisible();

  // The export follows the filters.
  await page.goto("/admin/audit-log?q=E2E+Admin&range=today");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile(await download.path(), "utf8");
  const lines = csv.trim().split(/\r?\n/);
  expect(lines[0]).toBe("When (UTC),Who,Email,Operation,Record type,Record id,Details,From");
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.slice(1).every((l) => l.includes("E2E Admin"))).toBe(true);

  await page.getByRole("link", { name: "Clear" }).click();
  await expect(page).toHaveURL(/\/admin\/audit-log$/);
});
