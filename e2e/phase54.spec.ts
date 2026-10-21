// Phase 54: the reference's task notification rules.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("the task rules list the reference's events, all off until switched on", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications?module=task");
  for (const label of [
    "Task moved to someone else",
    "Task rescheduled",
    "Task closed",
    "Task given to a group",
    "Task overdue",
    "Task rescheduled, to the record's owner",
    "Task completed, to the record's owner",
    "All tasks completed",
    "Task overdue, to the record's owner",
  ]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "All tasks completed", exact: true }).click();
  await expect(page.getByText("Sent to: Owner of the record the task belongs to")).toBeVisible();
  await expect(page.getByLabel("Send this notification")).not.toBeChecked();
});
