import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 284: settings forms listed only active choices and saving replaced the stored list with what
// was ticked, so a choice switched off after it was made was dropped by the next save. For the statuses
// archived, where none ticked means every completed status, that widened the setting. The forms now
// list the choices already made, marked "(inactive)", so they stay until unticked.

const email = `e2e-p284${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "kept-choices", ...args], { encoding: "utf8", shell: true });
  const m = /P284 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("settings keep choices switched off after they were made", async ({ page }) => {
  test.setTimeout(180_000);
  const ids = run("on", email) as { trigger: string; action: string; done: string; role: string; gone: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

    // A trigger lists its inactive action, ticked; saved as it is, it keeps it.
    await page.goto(`/admin/triggers/${ids.trigger}`);
    const action = page.getByRole("checkbox", { name: /E2E P284 action \(inactive\)/ });
    await expect(action).toBeChecked();
    await page.getByRole("button", { name: "Save" }).click();
    await page.waitForURL(/\/admin\/triggers$/, { timeout: 30_000 });
    expect(run("read").actionIds).toEqual([ids.action]);

    // The archive settings list the inactive status archived, ticked; saving keeps it, so the
    // setting does not widen to every completed status.
    await page.goto("/admin/request-settings");
    const done = page.getByRole("checkbox", { name: "E2E P284 done (inactive)" });
    await expect(done).toBeChecked();
    await done.locator("xpath=ancestor::form[1]").getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible({ timeout: 15_000 });
    expect(run("read").archiveStatusIds).toEqual([ids.done]);

    // The role's holder is offered (marked) and kept when the holders are saved.
    await page.goto(`/admin/org-roles/${ids.role}`);
    await expect(page.getByLabel("Whole organisation").locator("option:checked")).toHaveText(/E2E P284 Gone .* \(inactive\)/);
    await page.getByRole("button", { name: "Save holders" }).click();
    await expect(page.getByText("Holders saved.")).toBeVisible({ timeout: 15_000 });
    expect(run("read").holders).toEqual([ids.gone]);
  } finally {
    run("off", email);
  }
});
