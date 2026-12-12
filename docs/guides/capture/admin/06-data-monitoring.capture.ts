// Admin guide, "Data" and "Monitoring": import, export, backups, audit log, system log, system status.
// The backup schedule is filled in for the picture only; nothing is saved and "Back up now" is never pressed.
import { test } from "@playwright/test";
import { pageAs } from "../helpers";
import { content, open, part } from "./lib";

test("data", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/import");
    await part(page, "import-data", content(page));

    await open(page, "/admin/export-data");
    await part(page, "export-data", content(page));

    await open(page, "/admin/backups");
    const schedule = page.locator('section[aria-labelledby="schedule-title"]');
    await schedule.getByRole("checkbox", { name: "Back up on a schedule" }).check();
    await schedule.getByRole("radio", { name: "Every day" }).check();
    await schedule.getByLabel("At", { exact: true }).fill("02:15");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await part(page, "backups-schedule", schedule);
  } finally {
    await context.close();
  }
});

test("monitoring", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  try {
    await open(page, "/admin/system-status");
    // The line naming who hears of problems lists the built-in account: kept off the picture.
    await page.getByText("Problems are announced to").evaluateAll((els) => els.forEach((el) => ((el as HTMLElement).style.display = "none")));
    await part(page, "system-status-checks", page.locator('section[aria-labelledby="checks-title"]'), { width: 1640 });

    await open(page, "/admin/audit-log?q=Asha+Thomas");
    await page.locator("main tbody tr").evaluateAll((rows) => rows.slice(8).forEach((r) => ((r as HTMLElement).style.display = "none")));
    await part(page, "audit-log", content(page), { width: 1640 });

    await open(page, "/admin/system-log?q=backup");
    // The first few entries are enough to show the page; the rest would make the picture unreadably tall.
    await page.locator("main tbody tr").evaluateAll((rows) => rows.slice(6).forEach((r) => ((r as HTMLElement).style.display = "none")));
    // The table is wider than its box: the tick boxes, the sub module and the columns after the time are left out.
    await page.locator("main table tr > :nth-child(1), main table tr > :nth-child(4), main table tr > :nth-child(n+8)").evaluateAll((cells) => cells.forEach((c) => ((c as HTMLElement).style.display = "none")));
    await part(page, "system-log", content(page), { width: 1640 });
  } finally {
    await context.close();
  }
});
