import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 302: "Still with this person" links its problem, change and release counts to those lists
// narrowed to the person (?person=), which say so and offer the way back.

const email = `e2e-p302${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "person-list", ...args], { encoding: "utf8", shell: true });
  const m = /P302 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a person's open problems count links to the problem list narrowed to them", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make", email) as { tech: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/users/${ids.tech}`);
    const panel = page.getByRole("region", { name: "Still with this person" });
    await panel.getByRole("link", { name: "Open problems assigned: 1" }).click();
    await expect(page).toHaveURL(new RegExp(`/problems\\?view=open&person=${ids.tech}`));
    await expect(page.getByRole("status").filter({ hasText: "Showing only the problems assigned to" })).toContainText("E2E P302 Leaver");
    await expect(page.getByText("E2E P302 problem", { exact: true })).toBeVisible();
    await expect(page.getByText("E2E P302 other problem", { exact: true })).toHaveCount(0);

    // Back to everyone's.
    await page.getByRole("link", { name: "Show everyone's" }).click();
    await expect(page).not.toHaveURL(/person=/);
    await expect(page.getByText("E2E P302 other problem", { exact: true })).toBeVisible();
  } finally {
    run("off", email);
  }
});
