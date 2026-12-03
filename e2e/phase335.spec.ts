import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 335: a loan's "Due back" day is read in the zone of the person picking it. A technician in
// Auckland lends an asset due back on 14 January 2031: it is due at 23:59 there, and the page shows
// the 14th. It was read as 23:59 in the server's zone (India on the development server, 18:29 UTC),
// which is the 15th in Auckland, so the page showed the 15th. Global setup removes "E2E " records.

const email = `e2e-p335${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

const task = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "loan-day", ...args], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  return JSON.parse(/P335 (\{.*\})/.exec(out)![1]);
};

test("a loan's due day is the day picked, in the lender's own zone", async ({ page }) => {
  test.setTimeout(180_000);
  const made: { id: string; name: string } = task("make", email);
  await signIn(page, email, password);
  await page.goto(`/assets/${made.id}?tab=loans`);
  await page.getByLabel("Or a department").selectOption({ label: "E2E Department" });
  await page.getByLabel("Due back").fill("2031-01-14");
  await page.getByRole("button", { name: "Lend", exact: true }).click();
  await expect(page.getByText("Lent.")).toBeVisible({ timeout: 30_000 });

  // Due at 23:59 in Auckland on the 14th.
  expect(task("read", made.id)).toEqual({ dueAt: "2031-01-14T10:59:00.000Z" });
  await page.reload();
  const badge = page.getByText(/^On loan until /);
  await expect(badge).toContainText("14");
  await expect(badge).toContainText("2031");
  await expect(badge).not.toContainText("15");
  // Extending starts the day after.
  await expect(page.getByLabel("New due date")).toHaveAttribute("min", "2031-01-15");
});
