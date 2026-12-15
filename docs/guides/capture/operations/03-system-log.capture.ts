// Operations guide: Setup > System log. The log on this machine also holds entries left by
// automated test runs, so every picture and the clip show filtered views only. Nothing is deleted.
import { expect, test } from "@playwright/test";
import { beat, clip, pageAs, settle } from "../helpers";
import { assertClean, GUIDE, shotAround, warm } from "./ops";

const BACKUP_ALERTS = "/admin/system-log?module=Admin&q=Backups";
const ADMIN_ERRORS = "/admin/system-log?module=Admin&type=ERROR";

test("system log, filtered", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  // Wide enough that every column of the log fits without scrolling sideways.
  await page.setViewportSize({ width: 1920, height: 1000 });

  await page.goto(BACKUP_ALERTS);
  await settle(page);
  const filters = page.getByRole("form", { name: "Filter the system log" });
  const table = page.locator("table");
  await assertClean(table, "backup alerts");
  await shotAround(page, "log-filters", [page.getByRole("heading", { name: "System log", level: 1 }), filters]);
  // The table scrolls sideways inside its card, so the picture stops after the Type column:
  // from the first header cell to the Type cell of the last row shown.
  const firstColumns = async (name: string, rowsShown: number) => {
    const t = page.locator("table");
    const rows = t.locator("tbody tr");
    const last = Math.min(rowsShown, (await rows.count()) - 1);
    await shotAround(page, name, [t.locator("thead th").first(), t.locator("thead th").nth(5), rows.nth(last).locator("td").nth(5)]);
  };
  await firstColumns("log-backup-alerts", 5);

  await page.goto(ADMIN_ERRORS);
  await settle(page);
  await assertClean(page.locator("table"), "admin errors");
  await firstColumns("log-admin-errors", 3);

  // The views the clip passes through must be clean too.
  await page.goto("/admin/system-log?module=Admin");
  await settle(page);
  await assertClean(page.locator("table"), "admin module");
  await warm(page, ["/admin/system-log?module=Admin", BACKUP_ALERTS, "/admin/system-log?q=Backups&type=ERROR&module=Admin", "/admin/system-log?q=Backups&type=INFO&module=Admin"]);
  await context.close();
});

test("clip: filtering the system log", async ({ browser }) => {
  await clip(browser, GUIDE, "admin", "filter-system-log", async (page) => {
    await page.goto("/admin/system-log?module=Admin");
    await settle(page);
    await beat(page, 2000);
    const filters = page.getByRole("form", { name: "Filter the system log" });
    await filters.getByLabel("Filter by message or cause").click();
    await page.keyboard.type("Backups", { delay: 120 });
    await beat(page, 800);
    await filters.getByRole("button", { name: "Filter", exact: true }).click();
    await page.waitForURL(/q=Backups/);
    await settle(page);
    await beat(page, 2500);
    await filters.getByLabel("Type").selectOption("ERROR");
    await beat(page, 800);
    await filters.getByRole("button", { name: "Filter", exact: true }).click();
    await page.waitForURL(/type=ERROR/);
    await settle(page);
    await expect(page.locator("table")).toBeVisible();
    await beat(page, 2500);
    await filters.getByLabel("Type").selectOption("INFO");
    await beat(page, 800);
    await filters.getByRole("button", { name: "Filter", exact: true }).click();
    await page.waitForURL(/type=INFO/);
    await settle(page);
    await beat(page, 2500);
  });
});
