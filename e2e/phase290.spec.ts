import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 290: an SLA's site and its escalations' "Also notify" and "Reassign to" technicians were
// offered from active ones only. A site switched off after it was chosen was lost on the next save
// (no site means the SLA applies to all sites), and so were the technicians. They are now listed,
// marked "(inactive)", and kept.

const email = `e2e-p290${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "sla-kept", ...args], { encoding: "utf8", shell: true });
  const m = /P290 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("an SLA keeps its site and escalation technicians switched off since", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make", email) as { sla: string; site: string; gone: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/slas/${ids.sla}`);
    await expect(page.locator('select[name="siteId"] option:checked')).toHaveText("E2E P290 site (inactive)");
    await expect(page.locator('select[name="esc_RESOLUTION_1_users"] option:checked')).toHaveText("E2E P290 Gone (inactive)");
    await expect(page.locator('select[name="esc_RESOLUTION_1_reassign"] option:checked')).toHaveText("E2E P290 Gone (inactive)");
    await expect(async () => {
      if (/\/admin\/slas\/[^/]+$/.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: "Save" }).first().click();
      await page.waitForURL(/\/admin\/slas(\?|$)/, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    expect(run("read")).toEqual({ siteId: ids.site, notifyUserIds: [ids.gone], reassignToId: ids.gone });
  } finally {
    run("off", email);
  }
});
