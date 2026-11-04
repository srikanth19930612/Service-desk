// Phase 123: the CI's Downtimes tab shows a period (last 30 days by default) and its Downtime
// Summary: how much of the period the CI was down. A downtime outside the period is not
// listed until the period covers it.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the downtimes tab filters by period and sums the time down", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/cmdb/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P123 Mail relay");
  await page.getByLabel("CI type").selectOption({ label: "Application" });
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P123 Mail relay" })).toBeVisible();
  const ci = new URL(page.url()).pathname;

  // A downtime that ran yesterday for two hours, and one planned years ahead.
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await page.goto(`${ci}?tab=downtimes`);
  await page.getByLabel("Description").fill("E2E P123 Relay restart");
  await page.getByLabel("Scheduled start").fill(`${yesterday}T08:00`);
  await page.getByLabel("Scheduled end").fill(`${yesterday}T10:00`);
  await page.getByLabel("Actual start").fill(`${yesterday}T08:00`);
  await page.getByLabel("Actual end").fill(`${yesterday}T10:00`);
  await page.getByRole("button", { name: "Add downtime" }).click();
  await expect(page.getByText("Downtime added.")).toBeVisible();
  // The first downtime's edit form is on the page too, so the add form is picked by its button.
  const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add downtime" }) });
  await add.getByLabel("Description").fill("E2E P123 Far ahead");
  await add.getByLabel("Scheduled start").fill("2031-04-01T22:00");
  await add.getByLabel("Scheduled end").fill("2031-04-02T01:30");
  await add.getByRole("button", { name: "Add downtime" }).click();
  await expect(page.getByText("Downtime added.")).toBeVisible();

  // Last 30 days (the default): only yesterday's, and the summary counts its two hours.
  await page.goto(`${ci}?tab=downtimes`);
  await expect(page.getByRole("row").filter({ hasText: "E2E P123 Relay restart" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "E2E P123 Far ahead" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Downtime views" }).getByRole("link", { name: "All downtimes (1)" })).toBeVisible();
  await page.getByText("Downtime summary").click();
  await expect(page.getByText(/^Downtime from /)).toBeVisible();
  await expect(page.locator('[data-bar="downtime"]')).toContainText("(2h)");
  await expect(page.locator('[data-bar="downtime"]')).toHaveText(/^0\.\d+%|^[1-9]\d*(\.\d+)?%/);

  // All: both, and a custom range that covers neither.
  await page.getByLabel("Period", { exact: true }).selectOption("all");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("row").filter({ hasText: "E2E P123 Far ahead" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Downtime views" }).getByRole("link", { name: "All downtimes (2)" })).toBeVisible();
  await page.getByLabel("Period", { exact: true }).selectOption("custom");
  await page.getByLabel("From", { exact: true }).fill("2020-01-01");
  await page.getByLabel("To", { exact: true }).fill("2020-01-31");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("No downtimes in this period.")).toBeVisible();
  await expect(page.locator('[data-bar="downtime"]')).toHaveText(/^0% /);
});
