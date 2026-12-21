// Phase 382: the off-site copy in Setup > Backups. The development server lists no storage account
// in BACKUP_OFFSITE_ACCOUNTS, so switching the copy on is refused with the reason, and nothing is
// saved. The run adds no backups: the Phase 366 spec reads the newest one on this page, and the two
// may run at once. (Saving an allowed destination and each backup's copy are covered by
// src/lib/phase382.int.test.ts and the timer's run with stand-ins.)
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("switching on the off-site copy is refused while the server allows no storage account", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/backups");
  const schedule = page.getByRole("region", { name: "Schedule" });
  const offsite = schedule.getByRole("group", { name: "Off-site copy" });
  await expect(offsite).toContainText("The server allows no storage account yet");
  await expect(offsite.getByLabel("Copy each backup to Azure storage")).not.toBeChecked();
  await expect(offsite.getByLabel("Container")).toHaveValue("servicedesk-backups");

  await offsite.getByLabel("Copy each backup to Azure storage").check();
  await offsite.getByLabel("Storage account").fill("sdbackups");
  await schedule.getByRole("button", { name: "Save" }).click();
  await expect(offsite.getByText("The server allows no off-site copy yet.", { exact: false })).toBeVisible();
  // What was typed stays; nothing was saved.
  await expect(offsite.getByLabel("Storage account")).toHaveValue("sdbackups");
  await page.reload();
  await expect(schedule.getByRole("group", { name: "Off-site copy" }).getByLabel("Copy each backup to Azure storage")).not.toBeChecked();
  await expect(page.getByRole("region", { name: "Backups asked for" }).getByRole("columnheader", { name: "Copy off the server" })).toBeVisible();
});
