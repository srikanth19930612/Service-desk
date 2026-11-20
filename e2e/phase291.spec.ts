import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 291: the condition editor offered active values only, so a condition naming a category (or
// status, group...) switched off since showed nothing picked, and picking anything in that box dropped
// the old value. The editor now lists it, marked "(inactive)", and a value since removed as
// "A removed value", both picked; picking another value keeps them.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "chosen-criteria", ...args], { encoding: "utf8", shell: true });
  const m = /P291 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a condition shows and keeps values switched off or removed since", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make") as { trigger: string; category: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/triggers/${ids.trigger}`);
    const values = page.getByLabel("Values");
    await expect(values.locator("option:checked")).toHaveText(["E2E P291 category (inactive)", "A removed value"]);
    // Ctrl-click one more category: the multi-select keeps the ones already picked.
    const another = values.locator("option").first();
    const anotherId = await another.getAttribute("value");
    await another.click({ modifiers: ["Control"] });
    await expect(values.locator("option:checked")).toHaveCount(3);
    await expect(async () => {
      if (/\/admin\/triggers\/[^/]+$/.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: "Save" }).first().click();
      await page.waitForURL(/\/admin\/triggers$/, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    const saved = run("read") as { criteria: { conditions: { value: string[] }[] } };
    expect([...saved.criteria.conditions[0].value].sort()).toEqual([anotherId, ids.category, "removed-p291"].sort());
  } finally {
    run("off");
  }
});
