import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("email the vendor, add a note and cancel a contract, then find it all in Conversations and History", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/contracts/new");
  await page.getByLabel("Name").fill("E2E Mail contract");
  await page.getByLabel("Vendor").selectOption({ label: "E2E Contract vendor" });
  await page.getByLabel("Starts", { exact: true }).fill("2026-01-01");
  await page.getByLabel("Ends", { exact: true }).fill("2027-06-30");
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Mail contract" })).toBeVisible();

  // Email the Vendor: the address comes from the vendor, the text from the template.
  await page.locator("summary", { hasText: "Actions" }).click();
  await page.getByRole("link", { name: "Email the Vendor" }).click();
  await expect(page.getByText("<vendor-desk@e2e.test>")).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveValue(/Hello E2E Vendor contact/);
  await page.getByLabel("Subject").fill("E2E Renewal quote");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator('[data-conversation="email"]', { hasText: "E2E Renewal quote" })).toBeVisible();
  await expect(page.getByLabel("Subject")).toHaveCount(0);

  await page.getByLabel("Note").fill("E2E Asked for the renewal price.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.locator('[data-conversation="note"]', { hasText: "E2E Asked for the renewal price." })).toBeVisible();

  // Cancel Contract asks why; afterwards the contract shows as canceled and cannot be canceled again.
  await page.locator("summary", { hasText: "Actions" }).click();
  await page.locator('[data-item="cancel"] summary').click();
  await page.getByRole("button", { name: "Cancel contract" }).click();
  await expect(page.getByText("Say why it is canceled.").first()).toBeVisible();
  await page.getByLabel("Reason").fill("E2E The vendor stopped the service.");
  await page.getByRole("button", { name: "Cancel contract" }).click();
  await expect(page.getByText("Canceled on")).toBeVisible();
  await page.getByRole("link", { name: "Details" }).click();
  await expect(page.getByText("E2E The vendor stopped the service.")).toBeVisible();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Renewals" }).click();
  await expect(page.getByRole("heading", { name: "Renew Contract" })).toHaveCount(0);
  await page.locator("summary", { hasText: "Actions" }).click();
  await expect(page.locator('[data-item="cancel"]')).toHaveCount(0);

  await page.getByRole("link", { name: "History" }).click();
  for (const label of ["Canceled", "Note added", "Emailed the vendor"]) await expect(page.getByText(label, { exact: true })).toBeVisible();
});
