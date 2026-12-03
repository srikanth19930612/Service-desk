import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 327: "Change to requester" also unassigns the person's open tasks (here a request task) and
// the releases they engineer, and says so.

const email = `e2e-p327${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "work-listed", ...args], { encoding: "utf8", shell: true });
  const m = /P314 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("changing a technician to a requester unassigns their open request task", async ({ page }) => {
  test.setTimeout(120_000);
  // A switched-off technician owning an open request task (Phase 314's set-up).
  const ids = run("make", email) as { tech: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/users/${ids.tech}`);
    page.once("dialog", (d) => {
      expect(d.message()).toContain("the open releases they engineer, their open tasks");
      void d.accept();
    });
    await page.getByRole("button", { name: "Change to requester" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Changed to a requester" })).toContainText(
      "Now unassigned: 0 request(s), 0 problem(s), 0 change(s), 0 release(s), 1 task(s), 0 project task(s) and 0 milestone(s).",
      { timeout: 15_000 },
    );
    expect(run("read", email)).toEqual({ userType: "REQUESTER", taskOwner: null });
  } finally {
    run("off", email);
  }
});
