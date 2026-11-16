// Phase 202: a release stage's own schedule, as the reference shows it on Development to Review:
// set on the stage's card, kept, checked, in the history, and offered unticked by Copy release
// (global setup removes the "E2E " releases).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

test("a release stage's own schedule", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P202 ${run} Directory upgrade`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const releaseUrl = page.url().split("?")[0];

  // Development to Review have a schedule; Submission, Planning and Closure do not.
  await page.goto(`${releaseUrl}?tab=stages`);
  expect(await page.locator("[data-schedule]").evaluateAll((els) => els.map((e) => e.getAttribute("data-schedule")))).toEqual(["development", "testing", "uat", "deployment", "training", "review"]);
  const testing = page.getByRole("region", { name: "Testing schedule" });

  // An end before its start is refused, with what was typed kept.
  await testing.getByLabel("Scheduled start").fill("2031-09-05T09:00");
  await testing.getByLabel("Scheduled end").fill("2031-09-01T18:00");
  await testing.getByRole("button", { name: "Save schedule" }).click();
  await expect(testing.getByText("The scheduled end must be after the scheduled start.")).toBeVisible({ timeout: 15_000 });
  await expect(testing.getByLabel("Scheduled start")).toHaveValue("2031-09-05T09:00");

  // Saved and kept.
  await testing.getByLabel("Scheduled start").fill("2031-09-01T09:00");
  await testing.getByLabel("Scheduled end").fill("2031-09-05T18:00");
  await testing.getByLabel("Actual start").fill("2031-09-02T10:30");
  await testing.getByRole("button", { name: "Save schedule" }).click();
  await expect(testing.getByText("Schedule saved.")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(testing.getByLabel("Scheduled start")).toHaveValue("2031-09-01T09:00");
  await expect(testing.getByLabel("Scheduled end")).toHaveValue("2031-09-05T18:00");
  await expect(testing.getByLabel("Actual start")).toHaveValue("2031-09-02T10:30");
  await expect(testing.getByLabel("Actual end")).toHaveValue("");

  // The history says so.
  await page.goto(`${releaseUrl}?tab=history`);
  await expect(page.getByText("Stage schedule changed").first()).toBeVisible();
  await expect(page.getByText("Testing scheduled start").first()).toBeVisible();

  // Copy release offers each stage's scheduled dates unticked; ticked, the copy has them without the actual date.
  await page.goto(releaseUrl);
  await openActions(page);
  await page.locator('details[data-menu="actions"]').getByRole("link", { name: "Copy release", exact: true }).click();
  await expect(page.getByLabel("Testing: Scheduled start and end")).not.toBeChecked();
  await expect(page.getByLabel("Testing: Tasks")).toBeChecked();
  await page.getByLabel("Testing: Scheduled start and end").check();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New release" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Title", { exact: true }).fill(`${title} (copy)`);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${title} (copy)` })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${page.url().split("?")[0]}?tab=stages`);
  await expect(testing.getByLabel("Scheduled start")).toHaveValue("2031-09-01T09:00");
  await expect(testing.getByLabel("Actual start")).toHaveValue("");
  await expect(page.getByRole("region", { name: "Review schedule" }).getByLabel("Scheduled start")).toHaveValue("");
});
