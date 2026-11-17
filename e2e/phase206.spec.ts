// Phase 206: each stage of a release says who last updated it, and a change's Actions > Refresh
// schedule conflicts says what it found, as the reference has them (global setup removes the "E2E " records).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

test("who last updated a stage, and Refresh schedule conflicts", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A release: Testing's notes saved; Testing says who, Development nothing.
  const title = `E2E P206 ${run} Directory upgrade`;
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const releaseUrl = page.url().split("?")[0];
  await page.goto(`${releaseUrl}?tab=stages`);
  await expect(page.locator("[data-stage-updated]")).toHaveCount(0);
  const testing = page.locator("#stage-testing");
  await testing.getByRole("region", { name: "Testing schedule" }).getByLabel("Scheduled start").fill("2031-09-01T09:00");
  await testing.getByRole("button", { name: "Save schedule" }).click();
  await expect(testing.getByText("Schedule saved.")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(testing.locator("[data-stage-updated]")).toHaveText(/^Last updated by E2E Admin on /);
  await expect(page.locator("#stage-development [data-stage-updated]")).toHaveCount(0);

  // A change: Refresh schedule conflicts with no schedule, then with one.
  const change = `E2E P206 ${run} Rotate keys`;
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(change);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: change })).toBeVisible({ timeout: 30_000 });
  const changeUrl = page.url().split("?")[0];
  await openActions(page);
  await page.locator('details[data-menu="actions"]').getByRole("link", { name: "Refresh schedule conflicts", exact: true }).click();
  await expect(page).toHaveURL(/conflicts=checked/);
  await expect(page.getByRole("status").filter({ hasText: "Schedule conflicts checked" })).toHaveText(/the change has no scheduled start and end yet/);
  await page.goto(`${changeUrl}/edit`);
  await page.getByLabel("Scheduled start").fill("2041-03-07T09:00");
  await page.getByLabel("Scheduled end").fill("2041-03-07T11:00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: change })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${changeUrl}?conflicts=checked`);
  const status = page.getByRole("status").filter({ hasText: "Schedule conflicts checked" });
  await expect(status).toBeVisible();
  await expect(status).not.toContainText("no scheduled start");
});
