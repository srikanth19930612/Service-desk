import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 244: the reference's Time Elapsed Analysis on a request: its totals, then its time by status,
// group and technician, in working hours (so minutes depend on the time of day and are not checked).

test("a request's time elapsed analysis by status, group and technician", async ({ page }) => {
  test.setTimeout(180_000);
  const id = Date.now().toString(36).slice(-5);
  const subject = `E2E P244 ${id} Monitor flickers`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];

  // Unassigned at first.
  await page.getByRole("link", { name: "Time elapsed analysis" }).click();
  await expect(page).toHaveURL(/tab=status-time/);
  await expect(page.getByRole("heading", { name: /^Life of request: / })).toBeVisible();
  for (const label of ["Total time elapsed", "On hold time", "Assigned time in groups", "Assigned time by technicians", "Response time", "Resolution time"]) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
  const byTechnician = page.getByRole("region", { name: "By technician" });
  await expect(page.getByRole("region", { name: "By status" }).getByRole("cell", { name: /Open\s*\(now\)/ })).toBeVisible();
  await expect(byTechnician.getByRole("cell", { name: /Unassigned\s*\(now\)/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "By group" })).toBeVisible();

  // Picked up: the technician becomes the current one, and the unassigned stay stays listed.
  await page.goto(url);
  await page.getByRole("button", { name: "Pick up" }).click();
  await expect(page.getByRole("button", { name: "Pick up" })).toHaveCount(0, { timeout: 15_000 });
  await page.goto(`${url}?tab=status-time`);
  await expect(byTechnician.getByRole("cell", { name: /E2E Admin\s*\(now\)/ })).toBeVisible();
  await expect(byTechnician.getByRole("cell", { name: "Unassigned", exact: true })).toBeVisible();
});
