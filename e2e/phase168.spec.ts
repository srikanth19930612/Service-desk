// Phase 168: restore drills on Setup > System status. Two drills are recorded as
// scripts/restore-drill.sh records them (one passed, one failed on the settings key); the page lists
// them newest first with their result, restore time and detail. Only "E2E-" drills are made here,
// and they are removed again (the run's clean-up too).
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const db = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { stdio: "inherit", shell: true });

test.afterAll(() => db("drills-clear"));

test("System status lists the restore drills, passed and failed, newest first", async ({ page }) => {
  db("drills-clear");
  db("drill", "E2E-20261101T021500Z", "failed", "41");
  db("drill", "E2E-20261102T021500Z", "ok", "135");
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/system-status");
  const section = page.getByRole("region", { name: "Restore drills" });
  await expect(section.getByRole("heading", { name: "Restore drills" })).toBeVisible();

  const rows = section.getByRole("row").filter({ hasText: "E2E-2026110" });
  await expect(rows).toHaveCount(2);
  // Newest first: the passed one, with its restore time in minutes.
  await expect(rows.nth(0)).toContainText("E2E-20261102T021500Z");
  await expect(rows.nth(0).getByText("Passed", { exact: true })).toBeVisible();
  await expect(rows.nth(0)).toContainText("2 min 15 s");
  await expect(rows.nth(0)).toContainText("Restored and working in 135 s.");
  await expect(rows.nth(1).getByText("Failed", { exact: true })).toBeVisible();
  await expect(rows.nth(1)).toContainText("41 s");
  await expect(rows.nth(1)).toContainText("The settings key given does not open");
  await expect(section.getByText(/after every upgrade of the server/)).toBeVisible();
});
