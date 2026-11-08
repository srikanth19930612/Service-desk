// Phase 151: the reference's Activities queue: views, Showing, the created-time filter, and the
// list and board layouts (global setup removes the "E2E " activities).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the Activities queue lists my work and boards it", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  // A name of this run's own, so a retry does not meet the first attempt's activity.
  const title = `E2E P151 Swap the UPS battery ${Date.now().toString(36)}`;
  await page.goto("/activities/new");
  await page.getByLabel("Title").fill(title);
  // Due yesterday, so the list shows it late.
  await page.getByLabel("Due").fill(new Date(Date.now() - 86_400_000).toISOString().slice(0, 11) + "09:00");
  await page.getByRole("button", { name: "Create activity" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const activityUrl = page.url();

  // My Pending Activities by default: the activity with its creator, module and status.
  await page.goto("/activities");
  await expect(page.getByRole("heading", { level: 1, name: "My Pending Activities" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row.getByRole("link", { name: title })).toHaveAttribute("href", new URL(activityUrl).pathname);
  await expect(row).toContainText("Associated Module: General");
  await expect(row).toContainText("Status : Open");
  await expect(row).toContainText("(overdue)");

  // Only requests leaves it out; last week's activities do too.
  const filters = page.getByRole("form", { name: "Activity filters" });
  await filters.getByLabel("Showing").selectOption({ label: "Only Requests" });
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/showing=requests/);
  await expect(row).toHaveCount(0);
  await filters.getByLabel("Showing").selectOption({ label: "Only Tasks" });
  await filters.getByLabel("Time filter").selectOption({ label: "Last week" });
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/range=last_week/);
  await expect(row).toHaveCount(0);
  await filters.getByLabel("Time filter").selectOption({ label: "This week" });
  await filters.getByRole("button", { name: "Apply" }).click();
  await expect(row).toBeVisible();

  // The board, by status then by module.
  await page.getByRole("navigation", { name: "Activity layout" }).getByRole("link", { name: "Board" }).click();
  const board = page.getByRole("group", { name: "Activities by status" });
  const card = (column: RegExp) => board.getByRole("region", { name: column }).getByRole("listitem").filter({ hasText: title });
  await expect(card(/^Open: \d+$/)).toContainText("General Task");
  await filters.getByLabel("Group by").selectOption({ label: "Module" });
  await filters.getByRole("button", { name: "Apply" }).click();
  // By module just Requests and Tasks, as in the reference (Phase 156).
  await expect(page.getByRole("group", { name: "Activities by module" }).getByRole("region", { name: /^Tasks: \d+$/ })).toContainText(title);

  // Completed, it leaves my pending work and shows among all mine, on the board under Closed.
  await page.goto(activityUrl);
  await page.getByRole("button", { name: "Mark complete" }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  await page.goto("/activities?view=mine&showing=tasks");
  await expect(row).toHaveCount(0);
  await page.getByRole("heading", { level: 1, name: "My Pending Activities" }).click();
  await page.getByRole("navigation", { name: "Activity views" }).getByRole("link", { name: "All My Activities" }).click();
  await expect(row).toContainText("Status : Completed");
  await page.goto("/activities?view=mine-all&showing=tasks&mode=board");
  await expect(card(/^Closed: \d+$/)).toBeVisible();
});
