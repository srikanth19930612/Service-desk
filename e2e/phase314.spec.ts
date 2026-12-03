import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 314: "Still with this person" lists the open request tasks a person owns and the approvals
// waiting on them, each linked, instead of counts alone.

const email = `e2e-p314${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "work-listed", ...args], { encoding: "utf8", shell: true });
  const m = /P314 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a person's page links the tasks and approvals still with them", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make", email) as { tech: string; request: number; task: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/users/${ids.tech}`);
    const panel = page.getByRole("region", { name: "Still with this person" });
    const tasks = panel.locator('[data-work="tasks"]');
    await expect(tasks).toContainText("Open request tasks owned: 1");
    const task = tasks.getByRole("link", { name: /^E2E P314 toner \(/ });
    await expect(task).toHaveAttribute("href", `/tasks/request/${ids.task}`);
    const approvals = panel.locator('[data-work="approvals"]');
    await expect(approvals).toContainText("Approvals waiting on them: 1");
    await expect(approvals.getByRole("link", { name: /E2E P314 printer$/ })).toHaveAttribute("href", `/requests/${ids.request}?tab=approvals`);

    // The task's link opens it.
    await task.click();
    await expect(page).toHaveURL(new RegExp(`/tasks/request/${ids.task}`));
    await expect(page.getByText("E2E P314 toner").first()).toBeVisible();
  } finally {
    run("off", email);
  }
});
