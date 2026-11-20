import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 268: the stages' own schedules on the calendars. A release's Testing stage gets a schedule on
// its Stages tab (Phase 202); the release calendar's new "Showing: Stage schedules" draws it on its
// month, linked to the stage, with a card and the stages' legend, and the release itself is not drawn
// there. The change calendar offers the same choice (global setup removes the "E2E " records).

test("a release stage's schedule shows on the release calendar", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P268 ${run} Ledger upgrade`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const releaseUrl = page.url().split("?")[0];
  const number = releaseUrl.split("/").pop();

  await page.goto(`${releaseUrl}?tab=stages`);
  const testing = page.getByRole("region", { name: "Testing schedule" });
  await testing.getByLabel("Scheduled start").fill("2032-12-06T09:00");
  await testing.getByLabel("Scheduled end").fill("2032-12-08T18:00");
  await testing.getByRole("button", { name: "Save schedule" }).click();
  await expect(testing.getByText("Schedule saved.")).toBeVisible({ timeout: 15_000 });

  // December 2032, the stage schedules (the month named, not "this month").
  await page.goto("/releases/calendar?view=month&date=2032-12-01");
  await page.getByLabel("Showing").selectOption({ label: "Stage schedules" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/show=stages/);
  const grid = page.getByRole("region", { name: "Stage schedules, December 2032" });
  const bar = grid.locator(`a[href="/releases/${number}?tab=stages#stage-testing"]`).first();
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("Testing");
  await expect(grid.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);
  await bar.hover();
  const card = page.getByRole("tooltip").filter({ hasText: title }).first();
  await expect(card).toContainText("Release stage schedule");
  await expect(card).toContainText("Actual: —");
  await expect(page.getByRole("list", { name: "Stages" })).toContainText("Testing");

  // The change calendar offers the same choice.
  await page.goto("/changes/calendar");
  await expect(page.getByLabel("Showing").locator("option")).toHaveText(["Changes", "Freeze and maintenance windows", "Planned downtimes", "Stage schedules"]);
});
