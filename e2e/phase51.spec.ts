// Phase 51: the reference's asset notification rules, with loan extension.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("the asset rules list the reference's events, and the loan rule counts before or after and repeats", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications?module=asset");
  for (const label of [
    "Warranty ending soon",
    "Licence ending soon",
    "Prohibited software found",
    "Asset assigned",
    "Asset confirmation still waiting",
    "Asset received",
    "Asset not received",
    "Asset taken back",
    "Asset added to a department",
    "Consumable given to someone",
    "Stock below its reorder level",
    "Asset lent",
    "Loan extended",
    "Loan due back",
  ]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "Loan due back", exact: true }).click();
  await page.getByLabel("Notify loan expiry (days)").fill("2");
  await page.getByLabel("Before or after the date").selectOption("after");
  await page.getByLabel("Keep reminding every (days)").selectOption("3");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Template saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Notify loan expiry (days)")).toHaveValue("2");
  await expect(page.getByLabel("Before or after the date")).toHaveValue("after");
  await expect(page.getByLabel("Keep reminding every (days)")).toHaveValue("3");
  // Leave the rule as it was.
  await page.getByLabel("Notify loan expiry (days)").fill("");
  await page.getByLabel("Before or after the date").selectOption("before");
  await page.getByLabel("Keep reminding every (days)").selectOption("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Template saved.")).toBeVisible();
  // The expiry reminders moved here from Asset settings.
  await page.goto("/admin/asset-settings");
  await expect(page.getByRole("link", { name: "Notification rules" })).toBeVisible();
});

test("an open loan can be extended to a later date", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/assets/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P51 Projector");
  await page.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P51 Projector" })).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}?tab=loans`);
  await page.getByRole("combobox", { name: "Borrower" }).fill("E2E Requester");
  await page.getByRole("option", { name: /E2E Requester/ }).getByRole("button").click();
  await page.getByRole("button", { name: "Lend", exact: true }).click();
  // The lend form goes once the asset is on loan; the loan row shows instead.
  await expect(page.getByRole("button", { name: "Extend loan" })).toBeVisible();
  const later = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("New due date").fill(later);
  await page.getByRole("button", { name: "Extend loan" }).click();
  await expect(page.getByText("Loan extended.")).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}?tab=history`);
  await expect(page.getByText(`Due ${later}`)).toBeVisible();
});
