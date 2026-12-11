// Operations guide: Setup > Data and Setup > System status. Read-only: "Check now" is never pressed
// (it can announce problems by bell and mail).
import { test } from "@playwright/test";
import { beat, clip, pageAs, settle } from "../helpers";
import { assertClean, GUIDE, hideTestRows, shotAround, warm } from "./ops";

const section = (id: string) => `section[aria-labelledby="${id}"]`;

test("setup data group and system status", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");

  // Setup home: the Data group holds every operations page.
  await page.goto("/admin");
  await settle(page);
  const dataCard = page
    .locator("div, section")
    .filter({ has: page.getByRole("heading", { name: "Data", exact: true }) })
    .filter({ has: page.getByRole("link", { name: "Import history" }) })
    .last();
  await assertClean(dataCard, "Data card");
  await shotAround(page, "setup-data-group", [dataCard], 6);

  await page.goto("/admin/system-status");
  await settle(page);
  await hideTestRows(page);

  // The page header with Check now.
  await shotAround(page, "status-header", [page.getByRole("heading", { name: "System status", level: 1 }), page.getByRole("button", { name: "Check now" })]);

  // The checks table only: the line under it names the people alerts go to.
  const checks = page.locator(section("checks-title"));
  await assertClean(checks.locator("table"), "checks table");
  await shotAround(page, "status-checks", [checks.locator("h2"), checks.locator("table")]);
  await shotAround(page, "status-worker-problem", [checks.locator("thead"), checks.locator('tr[data-check="worker"]')]);

  // Scheduled jobs: the heading and the first rows.
  const jobs = page.locator(section("jobs-title"));
  const rows = jobs.locator("tbody tr:visible");
  await assertClean(rows.nth(7), "jobs rows");
  await shotAround(page, "status-jobs", [jobs.locator("h2"), jobs.locator("thead"), rows.nth(7)]);

  const version = page.locator(section("version-title"));
  const outside = page.locator(section("outside-title"));
  await shotAround(page, "status-version", [version]);
  await shotAround(page, "status-outside", [outside]);

  const backups = page.locator(section("backups-title"));
  const drills = page.locator(section("drills-title"));
  await assertClean(backups, "recent backups");
  await assertClean(drills, "restore drills");
  await shotAround(page, "status-backups-drills", [backups, drills]);

  await warm(page, ["/admin", "/admin/system-status"]);
  await context.close();
});

test("clip: reading system status", async ({ browser }) => {
  await clip(browser, GUIDE, "admin", "read-system-status", async (page) => {
    await page.goto("/admin");
    await settle(page);
    await beat(page, 1500);
    await page.getByRole("link", { name: "System status" }).first().click();
    await page.waitForURL("**/admin/system-status");
    await settle(page);
    await hideTestRows(page);
    // The line under the checks names the people alerts go to (real accounts): kept off screen.
    await page.locator(`${section("checks-title")} > p`).evaluate((p) => ((p as HTMLElement).style.display = "none"));
    await beat(page, 2500);
    // Down through the checks, the jobs, version and the backups, a little at a time.
    for (let i = 0; i < 9; i++) {
      await page.mouse.wheel(0, 300);
      await beat(page, 1300);
      await hideTestRows(page);
    }
    await beat(page, 1500);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await beat(page, 1500);
  });
});
