// Phase 205: a change stage's own schedule (UAT's four dates, the Release stage's actual ones) and
// the Review stage's Next review on, on a change and a release, as the reference has them (global
// setup removes the "E2E " records).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function setNextReview(page: Page, value: string) {
  await region(page, "Next review on").getByLabel("Next review on").fill(value);
  await region(page, "Next review on").getByRole("button", { name: "Save" }).click();
  await expect(region(page, "Next review on").getByText("Saved.")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(region(page, "Next review on").getByLabel("Next review on")).toHaveValue(value);
}

test("a change's UAT and Release schedules, and Next review on", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const title = `E2E P205 ${run} Rotate keys`;
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Workflow").selectOption({ label: "Normal change" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const changeUrl = page.url().split("?")[0];

  // UAT: four dates; the Release stage: its actual dates only; no other stage has a schedule.
  await page.goto(`${changeUrl}?tab=stages`);
  expect(await page.locator("[data-schedule]").evaluateAll((els) => els.map((e) => e.getAttribute("data-schedule")))).toEqual(["uat", "release"]);
  const uat = region(page, "UAT schedule");
  const release = region(page, "Release schedule");
  await expect(release.getByLabel("Scheduled start")).toHaveCount(0);
  await uat.getByLabel("Scheduled start").fill("2031-09-01T09:00");
  await uat.getByLabel("Scheduled end").fill("2031-09-02T18:00");
  await uat.getByRole("button", { name: "Save schedule" }).click();
  await expect(uat.getByText("Schedule saved.")).toBeVisible({ timeout: 15_000 });
  await release.getByLabel("Actual start").fill("2031-09-03T10:00");
  await release.getByLabel("Actual end").fill("2031-09-03T08:00");
  await release.getByRole("button", { name: "Save schedule" }).click();
  await expect(release.getByText("The actual end must be after the actual start.")).toBeVisible({ timeout: 15_000 });
  await release.getByLabel("Actual end").fill("2031-09-03T12:00");
  await release.getByRole("button", { name: "Save schedule" }).click();
  await expect(release.getByText("Schedule saved.")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(uat.getByLabel("Scheduled end")).toHaveValue("2031-09-02T18:00");
  await expect(release.getByLabel("Actual start")).toHaveValue("2031-09-03T10:00");

  // Review: Next review on, kept.
  await setNextReview(page, "2031-12-01T11:00");

  // The history.
  await page.goto(`${changeUrl}?tab=history`);
  await expect(page.getByText("Stage schedule changed").first()).toBeVisible();
  await expect(page.getByText("UAT scheduled start").first()).toBeVisible();
  await expect(page.getByText("Next review on").first()).toBeVisible();

  // A release's Review stage has Next review on too.
  const releaseTitle = `E2E P205 ${run} Directory upgrade`;
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(releaseTitle);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: releaseTitle })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${page.url().split("?")[0]}?tab=stages`);
  await expect(page.locator("#stage-review [data-next-review]")).toHaveCount(1);
  await setNextReview(page, "2032-01-15T11:00");
});
