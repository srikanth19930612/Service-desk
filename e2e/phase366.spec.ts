// Phase 366: Setup > Backups. An administrator sets when backups run, how long they are kept and
// the folder; a folder the server does not allow and a week with no day are refused. "Back up now"
// asks the server's backup timer for one (one at a time), and the page follows the timer's
// check-in and what it did with each backup. The timer itself is played by the db task here.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p366", ...args], { stdio: "inherit", shell: true });
const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test.afterAll(() => task("off"));

test("an administrator schedules backups, asks for one now, and sees what the server's timer did", async ({ page }) => {
  test.setTimeout(180_000);
  task("on");
  await asAdmin(page);
  await page.goto("/admin/backups");
  await expect(page.getByRole("heading", { name: "Backups", level: 1 })).toBeVisible();
  const timer = page.getByTestId("backup-timer");
  await expect(timer).toHaveAttribute("data-state", "never");
  await expect(page.getByTestId("next-backup")).toContainText("Scheduled backups are off");

  const schedule = page.getByRole("region", { name: "Schedule" });
  const save = () => schedule.getByRole("button", { name: "Save" }).click();

  // A folder the server does not allow (none is listed in BACKUP_FOLDERS here).
  await schedule.getByLabel("Back up on a schedule").check();
  await schedule.getByLabel("Folder on the server").fill("/mnt/elsewhere");
  await save();
  await expect(schedule.getByText("The server allows backups only in the installation's own backups folder.", { exact: false })).toBeVisible();

  // On chosen days, but none chosen.
  await schedule.getByLabel("Folder on the server").fill("");
  await schedule.getByLabel("On these days").check();
  for (const day of ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) await schedule.getByLabel(day, { exact: true }).uncheck();
  await save();
  await expect(schedule.getByText("Choose at least one day.")).toBeVisible();

  // Every day, six hours from now in the desk's zone (so no scheduled time passes during the test), kept 30 days.
  const zone = ((await schedule.textContent()) ?? "").match(/desk's time zone, ([^.\s]+)\./)?.[1] ?? "UTC";
  const at = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(Date.now() + 6 * 3_600_000));
  await schedule.getByLabel("Every day").check();
  await schedule.getByLabel("At", { exact: true }).fill(at);
  await schedule.getByLabel("Keep backups for (days)").fill("30");
  await save();
  await expect(schedule.getByRole("status")).toHaveText("Backup settings saved. Backups run on this schedule.");
  await page.reload();
  await expect(page.getByTestId("next-backup")).toContainText("Next scheduled backup:");
  await expect(schedule.getByLabel("Back up on a schedule")).toBeChecked();
  await expect(schedule.getByLabel("Every day")).toBeChecked();
  await expect(schedule.getByLabel("At", { exact: true })).toHaveValue(at);
  await expect(schedule.getByLabel("Keep backups for (days)")).toHaveValue("30");

  // Back up now: waits for the server; a second one is refused meanwhile.
  const now = page.getByRole("region", { name: "Back up now" });
  const history = page.getByRole("region", { name: "Backups asked for" });
  await now.getByRole("button", { name: "Back up now" }).click();
  await expect(now.getByRole("status")).toHaveText("Backup asked for. The server starts it within five minutes.");
  await page.reload();
  const first = history.getByRole("row").nth(1);
  await expect(first).toContainText("Waiting for the server");
  await expect(first).toContainText("backups");
  await now.getByRole("button", { name: "Back up now" }).click();
  await expect(now.getByRole("alert")).toContainText("A backup is already waiting for the server.");

  // The timer checks in and makes it.
  task("timer");
  task("finish", "DONE");
  await page.reload();
  await expect(timer).toHaveAttribute("data-state", "ok");
  await expect(timer).toContainText("last checked in at");
  await expect(first).toContainText("Done");
  await expect(first).toContainText("E2E-");

  // The next one fails, and says why.
  await now.getByRole("button", { name: "Back up now" }).click();
  await expect(now.getByRole("status")).toBeVisible();
  task("finish", "FAILED");
  await page.reload();
  await expect(history.getByRole("row").nth(1)).toContainText("Failed");
  await expect(history.getByRole("row").nth(1)).toContainText("E2E: the backup folder is full.");
  await expect(history.getByRole("row").nth(2)).toContainText("Done");

  // Switched off again: no next time.
  await schedule.getByLabel("Back up on a schedule").uncheck();
  await save();
  await expect(schedule.getByRole("status")).toHaveText("Backup settings saved. Scheduled backups are off.");
  await page.reload();
  await expect(page.getByTestId("next-backup")).toContainText("Scheduled backups are off");
});
