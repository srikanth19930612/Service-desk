// Phase 142: the change calendar by month and week. It shows scheduled changes in their change
// type's colour, or the freeze and maintenance windows; it can draw the release schedule over
// the changes; and the Approved changes panel lists the approved changes of a period.
import { expect, test, type Page } from "@playwright/test";
import { DateTime } from "luxon";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { pickTemplate, signIn } from "./helpers";

async function newChange(page: Page, title: string, start: string, end: string, type?: string) {
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill(title);
  if (type) await page.getByLabel("Change type").selectOption({ label: type });
  await page.getByLabel("Scheduled start").fill(start);
  await page.getByLabel("Scheduled end").fill(end);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return page.url().split("?")[0];
}

test("the change calendar shows changes, windows, the release schedule and approved changes", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  // June 2031, far ahead of other test data.
  await page.goto("/admin/change-windows/new");
  await page.getByLabel("Name").fill("E2E P142 Mid-year freeze");
  await page.getByLabel("First start").fill("2031-06-14T00:00");
  await page.getByLabel("Length (hours)").fill("48");
  await page.getByLabel("Time zone").selectOption("Asia/Kolkata");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E P142 Mid-year freeze" })).toBeVisible();
  const changeUrl = await newChange(page, "E2E P142 Replace the firewall", "2031-06-03T09:00", "2031-06-05T18:00", "Major");
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P142 Firewall release");
  await page.getByLabel("Scheduled start").fill("2031-06-10T09:00");
  await page.getByLabel("Scheduled end").fill("2031-06-11T18:00");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P142 Firewall release" })).toBeVisible();

  // The Scheduler button opens the change's week.
  await page.goto(changeUrl);
  await page.getByRole("link", { name: "Scheduler" }).click();
  await expect(page).toHaveURL(/view=week&date=2031-06-03/);
  await expect(page.getByRole("region", { name: /^Changes, / }).getByRole("link", { name: /E2E P142 Replace the firewall/ })).toBeVisible();

  // The month: the change in its type's colour, with its hover card; no releases yet.
  await page.getByRole("link", { name: "Month" }).click();
  const grid = page.getByRole("region", { name: "Changes, June 2031" });
  const change = grid.getByRole("link", { name: /E2E P142 Replace the firewall/ });
  await expect(change).toHaveCSS("border-left-color", "rgb(220, 38, 38)");
  await change.hover();
  const card = page.getByRole("tooltip").filter({ hasText: "E2E P142 Replace the firewall" });
  await expect(card).toContainText("Approval status: Not configured");
  await expect(card).toContainText("Major");
  await expect(grid.getByRole("link", { name: /E2E P142 Firewall release/ })).toHaveCount(0);

  // The release schedule drawn over the changes.
  await page.getByLabel("Release schedule").check();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(grid.getByRole("link", { name: /E2E P142 Firewall release/ })).toBeVisible();
  await expect(page.getByText("Releases are drawn with a dashed border")).toBeVisible();

  // The windows instead of the changes.
  await page.getByLabel("Showing").selectOption("windows");
  await page.getByRole("button", { name: "Apply" }).click();
  const windows = page.getByRole("region", { name: "Freeze and maintenance windows, June 2031" });
  await expect(windows.getByLabel("E2E P142 Mid-year freeze").first()).toBeVisible();
  await expect(windows.getByRole("link", { name: /E2E P142 Replace the firewall/ })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Window kinds" })).toContainText("Freeze");

  // A pre-approved standard change in the next days is listed under Approved changes.
  const soon = DateTime.now().plus({ days: 3 }).set({ hour: 10, minute: 0 });
  await page.goto("/changes/new");
  await pickTemplate(page, "Restart a service (standard change)");
  await page.getByLabel("Title").fill("E2E P142 Restart the print spooler");
  await page.getByLabel("Scheduled start").fill(soon.toFormat("yyyy-MM-dd'T'HH:mm"));
  await page.getByLabel("Scheduled end").fill(soon.plus({ hours: 1 }).toFormat("yyyy-MM-dd'T'HH:mm"));
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P142 Restart the print spooler" })).toBeVisible();
  await page.goto("/changes/calendar");
  await page.getByText("Approved changes", { exact: true }).click();
  const approved = page.getByRole("region", { name: "Approved changes" });
  await approved.getByLabel("Period").selectOption("next_7");
  await approved.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("region", { name: "Approved changes" }).getByRole("listitem").filter({ hasText: "E2E P142 Restart the print spooler" })).toContainText("Pre-approved");
  await expect(page.getByRole("region", { name: "Approved changes" })).not.toContainText("E2E P142 Replace the firewall");
});
