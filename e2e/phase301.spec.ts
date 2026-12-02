import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 301: a technician's page offers "Change to requester", as the reference does: their open
// requests (and problems and changes) become unassigned, closed ones stay theirs.

const email = `e2e-p301${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "to-requester", ...args], { encoding: "utf8", shell: true });
  const m = /P301 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a technician changed to a requester leaves their open request unassigned", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make", email) as { tech: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/users/${ids.tech}`);
    page.on("dialog", (d) => void d.accept());
    await expect(async () => {
      if (!new URL(page.url()).search.includes("changed=requester")) await page.getByRole("button", { name: "Change to requester" }).click();
      await page.waitForURL(/changed=requester/, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    await expect(page.getByRole("status").filter({ hasText: "Changed to a requester" })).toContainText("Now unassigned: 1 request(s), 0 problem(s), 0 change(s), 0 release(s), 0 task(s), 0 project task(s) and 0 milestone(s). On the bench of 0 project(s).");
    await expect(page.getByRole("button", { name: "Change to requester" })).toHaveCount(0);
    expect(run("read", email)).toEqual({ userType: "REQUESTER", technicianId: null });
  } finally {
    run("off", email);
  }
});
