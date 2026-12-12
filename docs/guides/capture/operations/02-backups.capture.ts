// Operations guide: Setup > Backups. Staged with e2e/db-tasks.ts p366 ("on" keeps the backup
// settings and the timer's check-in aside, "timer" checks the timer in now, "off" removes the
// backups asked for since "on" and puts the settings back). On this machine no server timer runs,
// so a backup asked for stays "Waiting for the server". The backup scripts are never run.
import { expect, test } from "@playwright/test";
import { beat, clip, pageAs, settle } from "../helpers";
import { assertClean, GUIDE, p366, shotAround, warm } from "./ops";

const section = (id: string) => `section[aria-labelledby="${id}"]`;

test("backups: schedule, back up now and the timer", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "admin");
  p366("on");
  try {
    await page.goto("/admin/backups");
    await settle(page);
    const timer = page.locator(section("timer-title"));
    const schedule = page.locator(section("schedule-title"));
    const now = page.locator(section("now-title"));
    const history = page.locator(section("history-title"));

    // 1. As found on a new installation: the timer has never checked in.
    await shotAround(page, "backups-timer-never", [timer]);
    await shotAround(page, "backups-schedule-form", [schedule]);

    // 2. A folder the server does not allow is refused (nothing is saved).
    await schedule.getByLabel("Folder on the server").fill("/mnt/backups/servicedesk");
    await schedule.getByRole("button", { name: "Save" }).click();
    await expect(schedule.getByText("The server allows backups only")).toBeVisible();
    await shotAround(page, "backups-folder-refused", [schedule.getByText("Folder on the server", { exact: true }), schedule.getByRole("button", { name: "Save" })]);

    // 3. The timer checks in.
    p366("timer");
    await page.goto("/admin/backups");
    await settle(page);
    await shotAround(page, "backups-timer-ok", [timer]);
    await warm(page, ["/admin/backups"]);

    // 4. The clip: a daily schedule, saved, then Back up now.
    await clip(browser, GUIDE, "admin", "schedule-and-back-up-now", async (p) => {
      await p.goto("/admin/backups");
      await settle(p);
      await beat(p, 1500);
      const form = p.locator(section("schedule-title"));
      await form.scrollIntoViewIfNeeded();
      await beat(p, 800);
      await form.getByLabel("Back up on a schedule").check();
      await beat(p, 700);
      await form.getByLabel("Every day").check();
      await beat(p, 700);
      await form.getByLabel("At", { exact: true }).fill("02:15");
      await beat(p, 700);
      await form.getByLabel("Keep backups for (days)").fill("30");
      await beat(p, 900);
      await form.getByRole("button", { name: "Save" }).click();
      await expect(form.getByText("Backup settings saved")).toBeVisible();
      await beat(p, 2000);
      await p.locator(section("timer-title")).scrollIntoViewIfNeeded();
      await beat(p, 2500);
      const nowCard = p.locator(section("now-title"));
      await nowCard.scrollIntoViewIfNeeded();
      await beat(p, 1000);
      await nowCard.getByRole("button", { name: "Back up now" }).click();
      await expect(nowCard.getByText("Backup asked for")).toBeVisible();
      await beat(p, 1500);
      await p.locator(section("history-title")).scrollIntoViewIfNeeded();
      await expect(p.getByText("Waiting for the server")).toBeVisible();
      await beat(p, 2500);
    });

    // 5. After the clip: the next scheduled backup, the waiting backup, and a second one refused.
    await page.goto("/admin/backups");
    await settle(page);
    await shotAround(page, "backups-timer-next", [timer]);
    await assertClean(history, "backups asked for");
    await shotAround(page, "backups-waiting", [history.locator("h2"), history.locator("table")]);
    await now.getByRole("button", { name: "Back up now" }).click();
    await expect(now.getByText("A backup is already waiting")).toBeVisible();
    await shotAround(page, "backups-now-refused", [now]);
  } finally {
    p366("off");
    // As found: scheduled backups off, the timer never checked in, nothing asked for.
    await page.goto("/admin/backups");
    await expect(page.getByTestId("backup-timer")).toHaveAttribute("data-state", "never");
    await expect(page.getByLabel("Back up on a schedule")).not.toBeChecked();
    await expect(page.getByText("No backup has been asked for here yet.")).toBeVisible();
    await context.close();
  }
});
