import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, openMenuItem, signIn } from "./helpers";

// Phase 237: the reference's Stop Timer and Start Timer in a request's Actions menu (the request's
// own clock): stopping puts it On Hold with comments, starting puts it back to Open; and the menu's
// Add task from template and Submit for approval.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

const menu = (page: Page) => page.locator('details[data-menu="actions"]');
// The timer's confirmation, kept beside whichever of Stop timer and Start timer is showing.
const notice = (page: Page) => menu(page).locator("[data-timer-notice]");
// The side panel's Status (its in-place select, spot edit being on by default).
const statusIs = (page: Page, name: string) => expect(page.getByRole("combobox", { name: "Status", exact: true }).locator("option:checked")).toHaveText(name, { timeout: 15_000 });

test("a request's timer is stopped and started from its Actions menu", async ({ page }) => {
  test.setTimeout(240_000);
  const subject = `E2E P237 ${Date.now().toString(36).slice(-5)} Timed`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, subject);
  const number = url.split("/").pop();

  await openActions(page);
  await expect(menu(page).getByRole("button", { name: "Start timer" })).toHaveCount(0);
  await expect(menu(page).getByRole("link", { name: "Add task from template" })).toHaveAttribute("href", `/requests/${number}?tab=tasks#task-from-template`);
  await expect(menu(page).getByRole("link", { name: "Submit for approval" })).toHaveAttribute("href", `/requests/${number}?tab=approvals`);

  // Closed, Stop timer leaves no hidden form (and labels) on the page.
  await expect(page.locator("#stop-timer-comments")).toHaveCount(0);

  // Stop: On Hold, with the comments in the history.
  await openMenuItem(page, "stop-timer");
  const form = menu(page).locator('details[data-item="stop-timer"]');
  await form.getByLabel("Comments").fill("E2E waiting for the vendor");
  await form.getByRole("button", { name: "Save" }).click();
  // The menu swaps Stop timer for Start timer, and the confirmation outlives the swap.
  await expect(notice(page)).toHaveText("Timer stopped.", { timeout: 15_000 });
  await expect(menu(page).getByRole("button", { name: "Start timer" })).toBeVisible();
  await expect(form).toHaveCount(0);
  await page.reload();
  await statusIs(page, "On Hold");
  await page.goto(`${url}?tab=history`);
  await expect(page.getByText("E2E waiting for the vendor").first()).toBeVisible();

  // Start: back to Open; Stop timer is offered again.
  await page.goto(url);
  await openActions(page);
  await menu(page).getByRole("button", { name: "Start timer" }).click();
  await expect(notice(page)).toHaveText("Timer started.", { timeout: 15_000 });
  await expect(menu(page).locator('details[data-item="stop-timer"]')).toHaveCount(1);
  await page.reload();
  await statusIs(page, "Open");
  await openActions(page);
  await expect(menu(page).locator('details[data-item="stop-timer"]')).toHaveCount(1);
});
