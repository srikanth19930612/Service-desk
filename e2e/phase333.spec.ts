import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 333: an order raised in a currency that has since become the base currency keeps its own
// code stored. Its edit form shows the base currency's choice; saving it (here, a new title) used to
// write no currency and record "Currency: … → empty". It now keeps the code and records the title
// alone. Global setup removes "E2E " records.

const task = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "base-currency-order", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(/P333 (\{.*\})/.exec(out)![1]);
};

test("saving an order whose currency became the base keeps its currency", async ({ page }) => {
  test.setTimeout(180_000);
  const made: { id: string; base: string; title: string } = task();
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = `/purchases/${made.id}`;
  await page.goto(`${url}/edit`);
  // The form offers it as the base currency, the empty choice.
  await expect(page.getByLabel("Currency")).toHaveValue("");
  await expect(page.getByLabel("Currency").locator("option:checked")).toHaveText(`${made.base} (base currency)`);
  await page.getByLabel("Title", { exact: true }).fill(`${made.title} renamed`);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${made.title} renamed` })).toBeVisible({ timeout: 30_000 });

  const after: { currency: string | null; fields: string[] } = task("read", made.id);
  expect(after.currency).toBe(made.base);
  expect(after.fields).toEqual(["title"]);
  await page.goto(`${url}?tab=history`);
  await expect(page.locator("li li").filter({ hasText: "Title:" })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator("li li").filter({ hasText: "Currency:" })).toHaveCount(0);
});
