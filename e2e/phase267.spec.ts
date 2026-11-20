import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 267: a change's planned downtimes on the change calendar. A change gets a downtime on its
// Planning tab (Phase 207); the calendar's "Showing: Planned downtimes" draws it on its month, with a
// hover card, linked to the change's Planning; the changes themselves are not drawn there, and Showing
// goes back to the changes (global setup removes the "E2E " records).

test("a change's planned downtime shows on the change calendar", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P267 ${run} Storage migration`;
  const description = `E2E P267 ${run} Array offline`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Scheduled start").fill("2031-09-10T09:00");
  await page.getByLabel("Scheduled end").fill("2031-09-12T18:00");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const changeUrl = page.url().split("?")[0];

  await page.goto(`${changeUrl}?tab=planning`);
  const schedule = page.getByRole("region", { name: "Downtime schedule", exact: true });
  await schedule.locator("summary").filter({ hasText: "Add downtime" }).click();
  const add = schedule.locator("#add-downtime form");
  await add.getByLabel("Description").fill(description);
  await add.getByLabel("Scheduled start").fill("2031-09-11T22:00");
  await add.getByLabel("Scheduled end").fill("2031-09-12T02:00");
  await add.getByRole("button", { name: "Add downtime" }).click();
  await expect(page.getByText("Downtime added.")).toBeVisible({ timeout: 15_000 });

  // September 2031, shown with the planned downtimes (the period named, not "this month").
  await page.goto("/changes/calendar?view=month&date=2031-09-01&show=downtimes");
  const grid = page.getByRole("region", { name: "Planned downtimes, September 2031" });
  const bar = grid.getByRole("link", { name: new RegExp(description) }).first();
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("href", /\?tab=planning$/);
  await expect(grid.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);
  await bar.hover();
  const card = page.getByRole("tooltip").filter({ hasText: description }).first();
  await expect(card).toContainText("Planned downtime");
  await expect(card).toContainText(title);
  await expect(page.getByRole("list", { name: "Downtimes" })).toContainText("Planned downtime");

  // Back to the changes: the change is drawn, its downtime is not.
  await page.getByLabel("Showing").selectOption({ label: "Changes" });
  await page.getByRole("button", { name: "Apply" }).click();
  const changes = page.getByRole("region", { name: "Changes, September 2031" });
  await expect(changes.getByRole("link", { name: new RegExp(title) }).first()).toBeVisible();
  await expect(changes.getByRole("link", { name: new RegExp(description) })).toHaveCount(0);
});
