// Phase 132: a release's Planning has a Downtime list. A downtime added there over one of the
// release's CIs shows on that CI's Downtimes tab with origin "Release", without Edit or Delete.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a release plans a downtime over one of its CIs", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/cmdb/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P132 Payroll server");
  await page.getByLabel("CI type").selectOption({ label: "Application" });
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P132 Payroll server" })).toBeVisible();
  const ciUrl = new URL(page.url()).pathname;

  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P132 Payroll release");
  await page.getByLabel("CIs involved").selectOption([{ label: "E2E P132 Payroll server" }]);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P132 Payroll release" })).toBeVisible();
  const releaseUrl = page.url().split("?")[0];

  await page.goto(`${releaseUrl}?tab=planning`);
  const downtime = page.getByRole("region", { name: "Downtime" });
  await expect(downtime.getByText("No downtime planned.")).toBeVisible();
  await downtime.locator("summary").filter({ hasText: "Add downtime" }).click();
  const add = downtime.locator("form").filter({ has: page.getByRole("button", { name: "Add downtime" }) });
  await add.getByLabel("Description").fill("E2E P132 Cut-over");
  await add.getByLabel("Scheduled start").fill("2031-05-01T22:00");
  await add.getByLabel("Scheduled end").fill("2031-05-02T01:00");
  await add.getByLabel("CIs involved").selectOption([{ label: "E2E P132 Payroll server" }]);
  // Phase 136: the services affected, as text.
  await add.getByLabel("Services affected").fill("Payroll");
  await add.getByRole("button", { name: "Add downtime" }).click();
  await expect(page.getByText("Downtime added.")).toBeVisible();
  await expect(downtime.getByRole("row").filter({ hasText: "E2E P132 Cut-over" })).toContainText("Release");
  await expect(downtime.getByRole("row").filter({ hasText: "E2E P132 Cut-over" })).toContainText("Services: Payroll");

  // On the CI: listed (all periods, it is years ahead), from the release, not editable there.
  await page.goto(`${ciUrl}?tab=downtimes&period=all`);
  const row = page.getByRole("row").filter({ hasText: "E2E P132 Cut-over" });
  await expect(row.getByRole("link", { name: "Release" })).toBeVisible();
  await expect(row.getByText("Edit", { exact: true })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Delete" })).toHaveCount(0);
});
