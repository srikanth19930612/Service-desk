import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 322: someone who may delete a change (as a problem, release or project) may delete anyone's
// note on it, as on requests since Phase 318. Global setup removes "E2E " records.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "change-notes", ...args], { encoding: "utf8", shell: true });
const out = (s: string) => JSON.parse(/P319 (.+)/.exec(s)![1]);

test("the administrator deletes E2E Tech's note on a change", async ({ page }) => {
  test.setTimeout(120_000);
  const number = out(task("make")) as number;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/changes/${number}?tab=conversations`);

  const theirs = page.getByRole("listitem").filter({ hasText: "E2E P319 tech note" });
  // Delete, though not Edit: editing stays with the author.
  await expect(theirs.getByText("Edit", { exact: true })).toHaveCount(0);
  page.once("dialog", (d) => void d.accept());
  await theirs.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("E2E P319 tech note")).toHaveCount(0, { timeout: 15_000 });
  expect(out(task("read", String(number)))).toEqual(["E2E P319 admin note"]);

  await page.goto(`/changes/${number}?tab=history`);
  await expect(page.getByText("Note deleted")).toBeVisible();
  await expect(page.getByText("E2E P319 tech note")).toBeVisible();
});
