// Phase 381: Setup > Data retention. An administrator sets how long the trash, bell notifications
// and the System log are kept. All notifications kept less than read ones is refused; a shorter
// period that would delete something lists it and saves only when a box is ticked. The run never
// saves a shorter period: the trash texts other specs read stay at their 30 days (the int test
// proves the pages and purges follow the setting). Phase 414: the System log starts at 180 days
// and cannot go below, so the shorter period tried here is 200 days after 400.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (what: string) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p381", what], { stdio: "inherit", shell: true });

test.afterAll(() => task("off"));

test("an administrator sets how long things are kept, and a shorter period asks first", async ({ page }) => {
  test.setTimeout(120_000);
  task("on");
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/retention");
  await expect(page.getByRole("heading", { name: "Data retention", level: 1 })).toBeVisible();

  const trash = page.getByLabel("Keep in the trash for (days)");
  const read = page.getByLabel("Keep read notifications for (days)");
  const all = page.getByLabel("Keep all notifications for (days)");
  const log = page.getByLabel("Keep System log entries for (days)");
  await expect(trash).toHaveValue("30");
  await expect(read).toHaveValue("90");
  await expect(all).toHaveValue("365");
  await expect(log).toHaveValue("180");
  await expect(log).toHaveAttribute("min", "180");
  const save = () => page.getByRole("button", { name: "Save" }).click();

  // All notifications kept less than read ones.
  await all.fill("50");
  await save();
  await expect(page.getByText("Keep all notifications at least as long as read ones.")).toBeVisible();

  // A longer System log period deletes nothing, so it saves at once.
  await all.fill("400");
  await log.fill("400");
  await save();
  await expect(page.getByText("Data retention saved.")).toBeVisible();

  // A shorter one would delete the old entry: listed, not saved without the box.
  await page.reload();
  await expect(log).toHaveValue("400");
  await log.fill("200");
  await save();
  const box = page.getByRole("region", { name: "Saving deletes these for good" });
  await expect(box).toBeVisible();
  await expect(box).toContainText(/\d+ System log entr(y|ies), deleted at the hourly clean-up\./);
  await expect(box.getByLabel("Save anyway and delete them at the next clean-ups")).not.toBeChecked();

  // Back to 400 days: nothing to delete, so it saves at once.
  await log.fill("400");
  await save();
  await expect(page.getByText("Data retention saved.")).toBeVisible();
  await expect(box).toHaveCount(0);

  await page.reload();
  await expect(page.getByLabel("Keep all notifications for (days)")).toHaveValue("400");
  await expect(page.getByLabel("Keep System log entries for (days)")).toHaveValue("400");

  // The System log says how long it keeps entries.
  await page.goto("/admin/system-log");
  await expect(page.getByText("Kept 400 days (Setup > Data retention)", { exact: false })).toBeVisible();
});
