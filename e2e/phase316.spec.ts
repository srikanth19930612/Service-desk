import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 316: a request's own files can be removed from its side panel's Attachments, after a
// confirmation, by someone who may edit the request; History says so. A note's file is not among
// them. Global setup removes "E2E " records.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "request-files", ...args], { encoding: "utf8", shell: true });
const out = (s: string) => JSON.parse(/P316 (.+)/.exec(s)![1]);

test("a request's file is removed from its side panel and the history says so", async ({ page }) => {
  test.setTimeout(120_000);
  const number = out(task("make")) as number;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/requests/${number}?tab=details`);

  await page.locator('summary[aria-label="Show attachments"]').click();
  await expect(page.getByRole("link", { name: "screen.txt" })).toBeVisible();
  await expect(page.getByRole("link", { name: "log.txt" })).toBeVisible();
  page.once("dialog", (d) => {
    expect(d.message()).toBe("Do you want to delete the attachment?");
    void d.accept();
  });
  await page.getByRole("button", { name: "Remove screen.txt" }).click();
  // The row goes with the file, so wait for the request's files rather than its message.
  await expect.poll(() => out(task("read", String(number))), { timeout: 20_000 }).toEqual(["log.txt", "note.txt"]);

  await page.reload();
  await page.locator('summary[aria-label="Show attachments"]').click();
  await expect(page.getByRole("link", { name: "log.txt" })).toBeVisible();
  await expect(page.getByRole("link", { name: "screen.txt" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove note.txt" })).toHaveCount(0);

  await page.goto(`/requests/${number}?tab=history`);
  await expect(page.locator('[data-history-entry="attachment.removed"]')).toContainText("Attachment removed");
  await expect(page.locator('[data-history-entry="attachment.removed"]')).toContainText("screen.txt");
});
