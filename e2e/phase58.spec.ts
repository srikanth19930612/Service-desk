import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("add a note and email the vendor on a purchase order, then find both in Conversations and History", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill("E2E P58 Docking stations");
  await page.getByLabel("Vendor").selectOption({ label: "E2E Contract vendor" });
  await page.getByLabel("Line 1 description").fill("Docking station");
  await page.getByLabel("Line 1 quantity").fill("3");
  await page.getByLabel("Line 1 unit price").fill("150");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P58 Docking stations" })).toBeVisible();

  await page.locator("summary", { hasText: "Actions" }).click();
  await page.getByRole("link", { name: "Add Note" }).click();
  await page.getByLabel("Note").fill("E2E Vendor confirmed stock.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.locator('[data-conversation="note"]', { hasText: "E2E Vendor confirmed stock." })).toBeVisible();

  // Email the PO Vendor: the address comes from the vendor, the text from the template.
  await page.locator("summary", { hasText: "Actions" }).click();
  await page.getByRole("link", { name: "Email the PO Vendor" }).click();
  await expect(page.getByText("<vendor-desk@e2e.test>")).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveValue(/Hello E2E Vendor contact/);
  await page.getByLabel("Subject").fill("E2E Delivery date");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator('[data-conversation="email"]', { hasText: "E2E Delivery date" })).toBeVisible();

  await page.getByRole("link", { name: "History" }).click();
  for (const label of ["Note added", "Emailed the vendor"]) await expect(page.getByText(label, { exact: true })).toBeVisible();

  // The new templates are listed in Setup under the reference's names.
  await page.goto("/admin/notifications?module=purchase");
  for (const label of ["PO approval notification", "PO closure notification", "PO payment overdue notification", "PO notes notification", "Email purchase order vendor"]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
});
