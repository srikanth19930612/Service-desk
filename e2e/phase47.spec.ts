// Phase 47: the reference's request notification rules in Setup.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("the request rules list the reference's events, with their pickers", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications");
  for (const label of [
    "Technician replied (to followers)",
    "Requester replied (to followers)",
    "Note added (to followers)",
    "Email reply received (to the requester)",
    "New request by email rejected (to the sender)",
    "Request approved or rejected (to the requester)",
    "SLA changed (to the requester)",
    "Canceled request reopened (to the requester)",
    "Request canceled (to technicians)",
    "Canceled request reopened (to technicians)",
    "Follower added or removed (to the technician)",
    "An approver acted (to the people picked)",
  ]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  // The old combined followers rule is gone.
  await expect(page.getByRole("link", { name: "Reply, requester reply or note (to followers)" })).toHaveCount(0);

  // "An approver acted" goes to whoever sent it for approval until an admin says otherwise.
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "An approver acted (to the people picked)", exact: true }) });
  await expect(row.getByText("(nobody picked yet)")).toHaveCount(0);
  await row.getByRole("link").first().click();
  await expect(page.getByText("People to notify")).toBeVisible();
  await expect(page.getByLabel("Who sent it for approval")).toBeChecked();
  await expect(page.getByLabel("The requester")).not.toBeChecked();

  // The problem rules include a response to a problem's email.
  await page.goto("/admin/notifications?module=problem");
  await expect(page.getByRole("link", { name: "New response received", exact: true })).toBeVisible();
});
