import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 297: a change window's change types were offered from active ones only. A window limited to a
// type switched off since showed nothing ticked, and its next save stored no types, which means the
// window applies to every change. The window's own types are now listed, marked "(inactive)", and kept.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "window-kept", ...args], { encoding: "utf8", shell: true });
  const m = /P297 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a change window keeps a change type switched off since", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make") as { window: string; type: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/change-windows/${ids.window}`);
    await expect(page.getByLabel("E2E P297 type (inactive)")).toBeChecked();
    await expect(async () => {
      if (/\/admin\/change-windows\/[^/]+$/.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: "Save" }).first().click();
      await page.waitForURL(/\/admin\/change-windows$/, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    expect(run("read")).toEqual({ changeTypeIds: [ids.type] });
  } finally {
    run("off");
  }
});
