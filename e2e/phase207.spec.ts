// Phase 207: a change's Planning has the reference's Downtime schedule: the window on the change's
// own form (read-only there) and the change's own downtimes, added, edited and deleted there over
// its CIs. One shows on the CI's Downtimes tab with origin "Change", without Edit or Delete, and on
// the Downtime list of a release the change is in (global setup removes the "E2E " records).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a change plans its own downtimes over its CIs", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  const ciName = `E2E P207 ${run} Mail relay`;
  await page.goto("/cmdb/new");
  await page.getByLabel("Name", { exact: true }).fill(ciName);
  await page.getByLabel("CI type").selectOption({ label: "Application" });
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name: ciName })).toBeVisible({ timeout: 30_000 });
  const ciUrl = new URL(page.url()).pathname;

  const title = `E2E P207 ${run} Patch the relay`;
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Workflow").selectOption({ label: "Normal change" });
  await page.getByLabel("CIs involved").selectOption([{ label: ciName }]);
  await page.getByLabel("Downtime start").fill("2031-07-01T20:00");
  await page.getByLabel("Downtime end").fill("2031-07-01T21:00");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const changeUrl = page.url().split("?")[0];

  await page.goto(`${changeUrl}?tab=planning`);
  const schedule = page.getByRole("region", { name: "Downtime schedule", exact: true });
  // The window from the change's own form, read-only here.
  const formRow = schedule.locator('[data-downtime="form"]');
  await expect(formRow).toContainText("The change's downtime window");
  await expect(formRow.getByText("Edit", { exact: true })).toHaveCount(0);

  // Add one: the end must follow the start; the CIs are the change's.
  await schedule.locator("summary").filter({ hasText: "Add downtime" }).click();
  const add = schedule.locator("#add-downtime form");
  await add.getByLabel("Description").fill(`E2E P207 ${run} Relay down`);
  await add.getByLabel("Scheduled start").fill("2031-07-01T22:00");
  await add.getByLabel("Scheduled end").fill("2031-07-01T21:00");
  await add.getByRole("button", { name: "Add downtime" }).click();
  await expect(add.getByText("The end is before the start.")).toBeVisible({ timeout: 15_000 });
  await add.getByLabel("Description").fill(`E2E P207 ${run} Relay down`);
  await add.getByLabel("Scheduled start").fill("2031-07-01T22:00");
  await add.getByLabel("Scheduled end").fill("2031-07-02T01:00");
  await add.getByLabel("CIs involved").selectOption([{ label: ciName }]);
  await add.getByLabel("Services affected").fill("Mail");
  await add.getByRole("button", { name: "Add downtime" }).click();
  await expect(page.getByText("Downtime added.")).toBeVisible({ timeout: 15_000 });
  const own = schedule.locator('[data-downtime="own"]').filter({ hasText: `E2E P207 ${run} Relay down` });
  await expect(own).toContainText("Services: Mail");
  await expect(own).toContainText(`CIs: ${ciName}`);

  // Edit it.
  await own.locator("summary").filter({ hasText: "Edit" }).click();
  await own.locator("form").getByLabel("Description").fill(`E2E P207 ${run} Relay swap`);
  await own.locator("form").getByRole("button", { name: "Save downtime" }).click();
  await expect(page.getByText("Downtime saved.")).toBeVisible({ timeout: 15_000 });
  await expect(schedule.locator('[data-downtime="own"]').filter({ hasText: `E2E P207 ${run} Relay swap` })).toHaveCount(1);

  // On the CI: listed (all periods, it is years ahead), from the change, not editable there.
  await page.goto(`${ciUrl}?tab=downtimes&period=all`);
  const ciRow = page.getByRole("row").filter({ hasText: `E2E P207 ${run} Relay swap` });
  await expect(ciRow.getByRole("link", { name: "Change" })).toBeVisible();
  await expect(ciRow.getByText("Edit", { exact: true })).toHaveCount(0);
  await expect(ciRow.getByRole("button", { name: "Delete" })).toHaveCount(0);

  // A release started from the change lists it in its own Downtime list, from the change.
  await page.goto(`${changeUrl}?tab=links`);
  await page.getByRole("link", { name: "Start a release with this change" }).click();
  await page.getByLabel("Title").fill(`E2E P207 ${run} Mail release`);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P207 ${run} Mail release` })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${page.url().split("?")[0]}?tab=planning`);
  const releaseRow = page.getByRole("region", { name: "Downtime", exact: true }).locator('[data-downtime="change"]').filter({ hasText: `E2E P207 ${run} Relay swap` });
  await expect(releaseRow).toContainText("Change");
  await expect(releaseRow).toContainText(ciName);

  // Delete it from the change; the history has all three.
  await page.goto(`${changeUrl}?tab=planning`);
  page.once("dialog", (d) => d.accept());
  await schedule.getByRole("button", { name: `Delete downtime E2E P207 ${run} Relay swap` }).click();
  await expect(schedule.locator('[data-downtime="own"]')).toHaveCount(0, { timeout: 15_000 });
  await page.goto(`${changeUrl}?tab=history`);
  await expect(page.getByText("Downtime added").first()).toBeVisible();
  await expect(page.getByText("Downtime changed").first()).toBeVisible();
  await expect(page.getByText("Downtime deleted").first()).toBeVisible();
});
