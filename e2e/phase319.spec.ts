import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 319: a change's notes (as a problem's, release's and project's) can be edited by their
// author, as requests' notes since Phase 318; History records the text before and after. Global
// setup removes "E2E " records.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "change-notes", ...args], { encoding: "utf8", shell: true });
const out = (s: string) => JSON.parse(/P319 (.+)/.exec(s)![1]);

test("a change's note is edited by its author, and another's has no Edit", async ({ page }) => {
  test.setTimeout(120_000);
  const number = out(task("make")) as number;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/changes/${number}?tab=conversations`);

  const mine = page.getByRole("listitem").filter({ hasText: "E2E P319 admin note" });
  const theirs = page.getByRole("listitem").filter({ hasText: "E2E P319 tech note" });
  await expect(theirs).toBeVisible();
  await expect(theirs.getByText("Edit", { exact: true })).toHaveCount(0);

  await mine.getByText("Edit", { exact: true }).click();
  await mine.getByLabel("Note", { exact: true }).fill("E2E P319 admin note, edited");
  await mine.getByRole("button", { name: "Save note" }).click();
  // The note's text (the edit box, still open, holds it too).
  await expect(page.locator("p").filter({ hasText: /^E2E P319 admin note, edited$/ })).toBeVisible({ timeout: 15_000 });
  expect(out(task("read", String(number)))).toEqual(["E2E P319 admin note, edited", "E2E P319 tech note"]);

  await page.goto(`/changes/${number}?tab=history`);
  await expect(page.getByText("Note edited")).toBeVisible();
  await expect(page.getByText("E2E P319 admin note, edited")).toBeVisible();
});
