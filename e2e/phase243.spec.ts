import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 243: a request's History as the reference shows it: by day, each entry with its time and who
// did it, filtered by operation or field (the ones this history holds) and by period.

const db = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { stdio: "inherit", shell: true });
const isoDay = (daysBack: number) => new Date(Date.now() - daysBack * 86_400_000).toISOString().slice(0, 10);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

test("a request's History by day, filtered by operation, field and period", async ({ page }) => {
  test.setTimeout(240_000);
  const id = Date.now().toString(36).slice(-5);
  const subject = `E2E P243 ${id} Scanner`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, subject);
  const number = url.split("/").pop()!;

  // A note and a new subject today; the request raised 45 days ago.
  await page.goto(`${url}?compose=note#composer`);
  await page.getByRole("textbox", { name: "Message" }).fill(`P243 ${id} vendor called`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(`P243 ${id} vendor called`)).toBeVisible({ timeout: 15_000 });
  await page.goto(`${url}/edit`);
  await page.getByLabel("Subject *").fill(`${subject} on floor 2`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${subject} on floor 2` })).toBeVisible({ timeout: 30_000 });
  db("history-days-ago", number, "request.created", "45");

  // By day, newest first: today's note and edit, then the day the request was raised.
  await page.goto(`${url}?tab=history`);
  const days = page.locator("[data-history-day]");
  await expect(days).toHaveCount(2);
  await expect(days.first()).toContainText("Note added");
  await expect(days.first()).toContainText(`Subject: ${subject} → ${subject} on floor 2`);
  await expect(days.last()).toContainText("Request created");
  await expect(days.last()).not.toContainText("Note added");
  await expect(page.locator('[data-history-entry="comment.note"]')).toContainText("Performed by E2E Admin");

  // The filter offers what this history holds, and only while open.
  const menu = page.locator('details[data-lazy="history-filter"]');
  await expect(page.getByRole("checkbox", { name: "Note added" })).toHaveCount(0);
  await openDetails(menu);
  await expect(menu.getByRole("group", { name: "Operation" }).getByRole("checkbox", { name: "Note added" })).toBeVisible();
  await expect(menu.getByRole("group", { name: "Fields" }).getByRole("checkbox", { name: "Subject" })).toBeVisible();

  // An operation: the notes only, with a chip that takes it off.
  await menu.getByRole("checkbox", { name: "Note added" }).check();
  await menu.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/hop=comment\.note/);
  await expect(page.locator("[data-history-entry]")).toHaveCount(1);
  await expect(page.locator('[data-history-entry="comment.note"]')).toBeVisible();
  await page.getByRole("link", { name: "Remove the Note added filter" }).click();
  await expect(page).not.toHaveURL(/hop=/);
  await expect(page.locator('[data-history-entry="request.created"]')).toBeVisible();

  // A field: the entries that changed it.
  await openDetails(menu);
  await menu.getByRole("checkbox", { name: "Subject" }).check();
  await menu.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/hfield=subject/);
  await expect(page.locator("[data-history-entry]")).toHaveCount(1);
  await expect(page.locator("[data-history-entry]")).toContainText("Subject:");

  // A period keeps the field chosen; Clear filters takes both off.
  await page.getByLabel("Period", { exact: true }).selectOption({ label: "Last 30 days" });
  await expect(page).toHaveURL(/hrange=last30/);
  await expect(page).toHaveURL(/hfield=subject/);
  await expect(page.locator("[data-history-entry]")).toHaveCount(1);
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.locator('[data-history-entry="request.created"]')).toBeVisible();

  // Today leaves out the day the request was raised; a custom range around it keeps only that day.
  await page.getByLabel("Period", { exact: true }).selectOption({ label: "Today" });
  await expect(page).toHaveURL(/hrange=today/);
  await expect(page.locator('[data-history-entry="request.created"]')).toHaveCount(0);
  await expect(page.locator('[data-history-entry="comment.note"]')).toBeVisible();
  await page.getByLabel("Period", { exact: true }).selectOption({ label: "Custom range" });
  await page.getByLabel("From", { exact: true }).fill(isoDay(50));
  await page.getByLabel("To", { exact: true }).fill(isoDay(40));
  await page.getByRole("button", { name: "Apply period" }).click();
  await expect(page).toHaveURL(/hrange=custom/);
  await expect(page.locator("[data-history-entry]")).toHaveCount(1);
  await expect(page.locator('[data-history-entry="request.created"]')).toBeVisible();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue(isoDay(50));
});
