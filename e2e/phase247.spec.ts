import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 247: the reference's "Total Time Elapsed under each Status / Group / Technician" in the report
// library: each request's values from its history and the totals (minutes depend on the time of day in
// working hours, so they are not checked).

test("total time elapsed under each technician and status", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P247 ${Date.now().toString(36).slice(-5)} Badge reader`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const number = page.url().split("?")[0].split("/").pop()!;
  await page.getByRole("button", { name: "Pick up" }).click();
  await expect(page.getByRole("button", { name: "Pick up" })).toHaveCount(0, { timeout: 15_000 });

  // From the report library.
  await page.goto("/reports");
  await page.getByRole("link", { name: "Total time elapsed under each technician" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Total time elapsed under each technician" })).toBeVisible();
  const rows = page.locator(`tr[data-request="${number}"]`);
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "E2E Admin" })).toContainText("(now)");
  await expect(rows.filter({ hasText: "Unassigned" })).toHaveCount(1);
  await expect(rows.first()).toContainText(subject);
  const totals = page.getByRole("region", { name: /^Totals by technician/ });
  await expect(totals.getByRole("cell", { name: "Unassigned", exact: true })).toBeVisible();
  await expect(totals.getByRole("cell", { name: "E2E Admin", exact: true })).toBeVisible();

  // Under each status instead, and the request's link to its own analysis.
  // Phase 271: the box was "Time under each" before the report gained its changes one by one.
  await page.getByLabel("Status, group or technician").selectOption({ label: "Status" });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(/by=status/);
  await expect(page.getByRole("heading", { level: 1, name: "Total time elapsed under each status" })).toBeVisible();
  await expect(page.locator(`tr[data-request="${number}"]`)).toHaveCount(1);
  await expect(page.locator(`tr[data-request="${number}"]`)).toContainText("Open");
  await page.locator(`tr[data-request="${number}"]`).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/requests/${number}\\?tab=status-time`));
});
