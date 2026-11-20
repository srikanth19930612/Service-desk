import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 285: an additional field's choice removed after a record chose it had no option on the
// record's form, so saving the form (even to change only the title) cleared it. The form now offers
// it, marked "(removed)" and selected, and the save keeps it. Global setup removes "E2E " records.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "removed-choice", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(/P285 (\{.*\})/.exec(out)![1]);
};

test("a problem keeps an additional field value whose option was removed", async ({ page }) => {
  test.setTimeout(120_000);
  const { number } = run("make") as { number: number };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/problems/${number}/edit`);
  const tier = page.getByLabel("E2E P285 Tier");
  await expect(tier.locator("option:checked")).toHaveText("gold (removed)");
  const title = page.getByLabel("Title", { exact: true });
  await title.fill(`${await title.inputValue()} renamed`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(new RegExp(`/problems/${number}(\\?|$)`), { timeout: 30_000 });
  expect(run("read")).toMatchObject({ tier: "gold" });
  expect(run("read").title).toMatch(/renamed$/);
});
