import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 289: a rule whose stored conditions included one that no longer reads opened with no
// conditions at all, so saving it (even to rename it) made it match every request. The editor now
// shows the conditions that read and names the others; saving keeps the ones shown.
// Global setup removes "E2E " records.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "unreadable-trigger", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(/P289 (\{.*\})/.exec(out)![1]);
};

test("a trigger with a condition that no longer reads keeps the others, and says so", async ({ page }) => {
  test.setTimeout(120_000);
  const { trigger } = run("make") as { trigger: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/admin/triggers/${trigger}`);
  const warning = page.getByRole("alert").filter({ hasText: "can no longer be read" });
  await expect(warning).toContainText("One condition of this rule can no longer be read");
  await expect(warning).toContainText("subject gt abc");
  await expect(page.locator('input[value="printer"]')).toHaveCount(1);
  await expect(async () => {
    if (/\/admin\/triggers\/[^/]+$/.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: "Save" }).first().click();
    await page.waitForURL(/\/admin\/triggers$/, { timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
  expect(run("read").criteria).toEqual({ match: "all", conditions: [{ field: "subject", operator: "contains", value: "printer" }] });
});
