import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 269: the reference's free Comments on a request status change. With no reason asked by the
// settings (the default), the properties' status change takes Comments, which the request's History
// shows; the Activities board's status dialog offers Comments too, and its comment reaches the History.
// Global setup removes the "E2E " requests.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  // Picked up, so it is my pending work on the board.
  await page.getByRole("button", { name: "Pick up" }).click();
  await expect(page.getByRole("button", { name: "Pick up" })).toHaveCount(0);
  return page.url().split("?")[0];
}

test("a status change takes Comments, in the properties and on the board, and the History shows them", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const subject = `E2E P269 ${Date.now().toString(36).slice(-5)} Scanner offline`;
  const url = await newRequest(page, subject);

  // In the properties: the status and a comment.
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "In Progress" });
  await expect(page.locator('label[for="panel-reason"]')).toHaveText("Comments");
  await page.locator("#panel-reason").fill("Checked the cable first");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByRole("combobox", { name: "Status", exact: true }).locator("option:checked")).toHaveText("In Progress", { timeout: 15_000 });

  // On the board: the status dialog offers Comments, and its comment is kept.
  await page.goto("/activities?showing=requests&mode=board&group=status");
  await expect(page.locator('[role="group"][data-ready="true"]')).toBeVisible();
  const card = page.getByRole("listitem").filter({ hasText: subject });
  await card.getByRole("combobox", { name: `Move ${subject} to` }).selectOption({ label: "On Hold" });
  const dialog = page.getByRole("dialog", { name: "Status - On Hold" });
  await dialog.getByLabel("Comments", { exact: true }).fill("Waiting for the morning shift");
  await dialog.getByRole("button", { name: "Update" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });

  await page.goto(`${url}?tab=history`);
  await expect(page.getByText("· Checked the cable first")).toBeVisible();
  await expect(page.getByText("· Waiting for the morning shift")).toBeVisible();
});
