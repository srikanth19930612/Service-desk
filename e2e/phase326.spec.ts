import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 326: "Change to requester" (Phase 301) also unassigns the person's open project tasks and
// milestones, and says so. Global setup removes the "E2E " projects.

const email = `e2e-p326${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "person-projects", ...args], { encoding: "utf8", shell: true });
  const m = /P324 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("changing a technician to a requester unassigns their project task and milestone", async ({ page }) => {
  test.setTimeout(120_000);
  // A technician on a project's bench, owning its open task and milestone (Phase 324's set-up).
  const ids = run("make", email) as { tech: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/users/${ids.tech}`);
    page.once("dialog", (d) => {
      expect(d.message()).toContain("their open project tasks and milestones");
      void d.accept();
    });
    await page.getByRole("button", { name: "Change to requester" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Changed to a requester" })).toContainText(
      "Now unassigned: 0 request(s), 0 problem(s), 0 change(s), 0 release(s), 0 task(s), 1 project task(s) and 1 milestone(s). On the bench of 0 project(s).",
      { timeout: 15_000 },
    );
    expect(run("read", email)).toEqual({ userType: "REQUESTER", taskOwner: null, milestoneOwner: null });
  } finally {
    run("off", email);
  }
});
