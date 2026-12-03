import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 300: a person's page in Setup > Users lists what is still with them: open work assigned to
// them and the setup that names them, highlighted once they are switched off.

const email = `e2e-p300${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "work-with", ...args], { encoding: "utf8", shell: true });
  const m = /P300 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a technician switched off shows the work and setup still with them", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make", email) as { tech: string; request: number; sla: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/users/${ids.tech}`);
    const panel = page.getByRole("region", { name: "Still with this person" });
    await expect(panel).toContainText("They are switched off");
    const requests = panel.getByRole("link", { name: "Open requests assigned: 1" });
    await expect(requests).toBeVisible();
    await expect(panel.locator('[data-named="slas"]')).toContainText("E2E P300 SLA");
    await expect(panel.getByRole("link", { name: "E2E P300 SLA" })).toHaveAttribute("href", `/admin/slas/${ids.sla}`);

    // The count's link opens the request list filtered to them.
    await requests.click();
    await expect(page).toHaveURL(new RegExp(`/requests\\?view=open&technician=${ids.tech}`));
    await expect(page.getByText("E2E P300 printer")).toBeVisible();
  } finally {
    run("off", email);
  }
});
