// Phase 46: change notification rules with picked recipients.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("the change rules list the reference's events, and a rule's technicians are picked in Setup", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications?module=change");
  for (const label of ["New change created", "Record detached from a change", "CI downtime scheduled", "CI downtime canceled", "Change closed", "Approval action on a change", "Change edited during or after CAB evaluation"]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "New change created", exact: true }) });
  await expect(row.getByText("(nobody picked yet)")).toBeVisible();

  await row.getByRole("link", { name: "New change created" }).click();
  await expect(page.getByText("Technicians to notify")).toBeVisible();
  try {
    await page.getByLabel("E2E Tech", { exact: true }).check();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Template saved.")).toBeVisible();
    await page.goto("/admin/notifications?module=change");
    await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name: "New change created", exact: true }) }).getByText("(nobody picked yet)")).toHaveCount(0);

    // Saving the text again keeps who was picked.
    await page.getByRole("link", { name: "New change created", exact: true }).click();
    await expect(page.getByLabel("E2E Tech", { exact: true })).toBeChecked();
  } finally {
    await page.goto("/admin/notifications?module=change");
    await page.getByRole("link", { name: "New change created", exact: true }).click();
    await page.getByLabel("E2E Tech", { exact: true }).uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Template saved.")).toBeVisible();
  }

  // The roles rule offers the change roles.
  await page.goto("/admin/notifications?module=change");
  await page.getByRole("link", { name: "Change edited during or after CAB evaluation", exact: true }).click();
  await expect(page.getByText("Change roles to notify")).toBeVisible();
  await expect(page.getByLabel("Change manager", { exact: true })).toBeVisible();
});
