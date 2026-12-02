import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 321: a request note's Edit also changes whether the requester sees it and its files (the
// note's own, each with Remove, and new ones). Global setup removes "E2E " records.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "note-files", ...args], { encoding: "utf8", shell: true });
const out = (s: string) => JSON.parse(/P321 (.+)/.exec(s)![1]);
const txt = (name: string, text: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });

test("a note's Edit makes it visible, removes its file and attaches another", async ({ page }) => {
  test.setTimeout(120_000);
  const number = out(task("make")) as number;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/requests/${number}?tab=conversations`);

  const note = page.locator("li").filter({ hasText: "E2E P321 the note" }).filter({ has: page.locator("[data-note-actions]") }).last();
  await expect(note).toContainText("· internal");
  await note.getByText("Edit note").click();
  await note.getByRole("checkbox", { name: "Visible to the requester" }).check();
  await note.getByRole("checkbox", { name: "Remove old.txt" }).check();
  await note.getByLabel("Attachments", { exact: true }).filter({ visible: true }).setInputFiles(txt("e2e-p321-new.txt", "New log"));
  await note.getByRole("button", { name: "Save note" }).click();

  await expect.poll(() => out(task("read", String(number))), { timeout: 20_000 }).toEqual({ isPublic: true, files: ["e2e-p321-new.txt"] });
  await page.reload();
  const saved = page.locator("li").filter({ hasText: "E2E P321 the note" }).filter({ has: page.locator("[data-note-actions]") }).last();
  await expect(saved).toContainText("· visible to requester");
  await expect(saved.getByRole("link", { name: "e2e-p321-new.txt" })).toBeVisible();
  await expect(saved.getByRole("link", { name: "old.txt", exact: true })).toHaveCount(0);

  await page.goto(`/requests/${number}?tab=history`);
  await expect(page.locator('[data-history-entry="comment.note_edited"]')).toContainText("Visible to the requester");
  await expect(page.locator('[data-history-entry="attachment.added"]')).toContainText("e2e-p321-new.txt");
  await expect(page.locator('[data-history-entry="attachment.removed"]')).toContainText("old.txt");
});
