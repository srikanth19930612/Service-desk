import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 280: the priority matrix draws only active impacts and urgencies and offered only active
// priorities, and saving deleted every cell first. The cells of an impact switched off were lost,
// and a cell set to a priority since switched off showed as empty and was cleared. Both stay now.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { encoding: "utf8", shell: true });
  const m = /P280 (.*)/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("saving the priority matrix keeps the cells it does not show and a cell's inactive priority", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("matrix") as { team: string; site: string; gone: string; urgency: string; urgencyName: string; priority: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto("/admin/priority-matrix");
    // The active impact's cell shows its inactive priority; the inactive impact has no row.
    const cell = page.getByLabel(`Priority for E2E P280 team impact and ${ids.urgencyName} urgency`, { exact: true });
    await expect(cell.locator("option:checked")).toHaveText("E2E P280 gone (inactive)");
    await expect(page.getByRole("rowheader", { name: "E2E P280 site" })).toHaveCount(0);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Priority matrix saved.")).toBeVisible({ timeout: 15_000 });
    expect(run("matrix-read")).toEqual([`${ids.site}=${ids.priority}`, `${ids.team}=${ids.gone}`].sort());

    // Choosing an active priority for the cell replaces the inactive one, and the hidden cell stays.
    await page.reload();
    await cell.selectOption(ids.priority);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Priority matrix saved.")).toBeVisible({ timeout: 15_000 });
    expect(run("matrix-read")).toEqual([`${ids.site}=${ids.priority}`, `${ids.team}=${ids.priority}`].sort());
  } finally {
    run("matrix-clear");
  }
});
