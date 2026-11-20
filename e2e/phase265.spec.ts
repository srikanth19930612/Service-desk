import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, openMenuItem, signIn } from "./helpers";

// Phase 265: the reference's on-hold reports. A request is put on hold (Stop timer), then shows in
// "Time elapsed under on-hold status" with its status, and in "Detailed on-hold time periods" as
// still on hold; both are reached from the report library.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0].split("/").pop()!;
}

test("a request put on hold shows in both on-hold reports", async ({ page }) => {
  test.setTimeout(240_000);
  const subject = `E2E P265 ${Date.now().toString(36).slice(-5)} Waiting on vendor`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const number = await newRequest(page, subject);

  await openActions(page);
  await openMenuItem(page, "stop-timer");
  const form = page.locator('details[data-menu="actions"] details[data-item="stop-timer"]');
  await form.getByLabel("Comments").fill("E2E P265 vendor parts");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.locator('details[data-menu="actions"] [data-timer-notice]')).toHaveText("Timer stopped.", { timeout: 15_000 });

  // From the library to the time under on-hold status.
  await page.goto("/reports");
  await page.getByRole("link", { name: "Time elapsed under on-hold status" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Time elapsed under on-hold status" })).toBeVisible();
  const timeRow = page.locator(`tr[data-request="${number}"]`).first();
  await expect(timeRow.getByRole("link")).toBeVisible();
  await expect(timeRow).toContainText(subject);
  await expect(timeRow).toContainText("On Hold");
  await expect(page.getByRole("columnheader", { name: "Technician under on-hold" })).toBeVisible();

  // The same hold, one period, still running.
  await page.getByLabel("Report").selectOption({ label: "Detailed on-hold time periods" });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(/view=periods/);
  const periodRow = page.locator(`tr[data-request="${number}"]`);
  await expect(periodRow).toHaveCount(1);
  await expect(periodRow).toContainText("On Hold");
  await expect(periodRow).toContainText("Still on hold");
});
