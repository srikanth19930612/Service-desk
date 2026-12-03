import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 318: Edit and Delete beside a request's notes, as the reference has them: the author edits
// their own note; the author, or someone who may delete the request, deletes one. History records
// both. Global setup removes "E2E " records.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "request-notes", ...args], { encoding: "utf8", shell: true });
const out = (s: string) => JSON.parse(/P318 (.+)/.exec(s)![1]);
/** One note's entry in the conversation (not the day around both). */
const entry = (page: Page, text: string, other: string) => page.locator("li").filter({ hasText: text }).filter({ hasNotText: other });

test("a request's note is edited by its author and another's note is deleted", async ({ page }) => {
  test.setTimeout(120_000);
  const number = out(task("make")) as number;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/requests/${number}?tab=conversations`);

  const mine = entry(page, "E2E P318 admin note", "E2E P318 tech note");
  const theirs = entry(page, "E2E P318 tech note", "E2E P318 admin note");
  // Their own note: Edit and Delete; E2E Tech's: Delete only (the administrator may delete requests).
  await expect(mine.getByText("Edit note")).toBeVisible();
  await expect(theirs.getByText("Edit note")).toHaveCount(0);
  await expect(theirs.getByRole("button", { name: "Delete note" })).toBeVisible();

  await mine.getByText("Edit note").click();
  await mine.getByLabel("Note", { exact: true }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("E2E P318 admin note, edited");
  await mine.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("E2E P318 admin note, edited")).toBeVisible({ timeout: 15_000 });

  page.once("dialog", (d) => void d.accept());
  await theirs.getByRole("button", { name: "Delete note" }).click();
  await expect(page.getByText("E2E P318 tech note")).toHaveCount(0, { timeout: 15_000 });
  expect(out(task("read", String(number)))).toEqual(["E2E P318 admin note, edited"]);

  await page.goto(`/requests/${number}?tab=history`);
  const edited = page.locator('[data-history-entry="comment.note_edited"]');
  await expect(edited).toContainText("Note edited");
  await expect(edited).toContainText("E2E P318 admin note, edited");
  await expect(page.locator('[data-history-entry="comment.note_deleted"]')).toContainText("E2E P318 tech note");
});
