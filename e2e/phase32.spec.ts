import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a problem records the assets involved, from the form and on its Assets tab", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/problems/new");
  await page.getByLabel("Title").fill("E2E p32 printer fleet");
  const assets = page.getByLabel("Assets involved");
  await expect(assets).toBeVisible();
  await expect(page.getByLabel("CIs involved")).toBeVisible();
  // The choices are whatever assets exist; link the first one when there is one.
  const choices = await assets.getByRole("checkbox").count();
  if (choices) await assets.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p32 printer fleet" })).toBeVisible();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Assets" }).click();
  if (choices) await expect(page.getByRole("button", { name: "Unlink" }).first()).toBeVisible();
  else await expect(page.getByText("No assets involved.")).toBeVisible();
  await expect(page.getByLabel("Asset tag")).toBeVisible();
});

test("the release form has the reference's classification fields", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/releases/new");
  for (const label of ["Release type", "Impact", "Urgency", "Reason for change", "Category", "Assets involved", "CIs involved"]) {
    await expect(page.getByLabel(label, { exact: true }), label).toBeVisible();
  }
  await page.goto("/changes/new");
  await expect(page.getByLabel("Change approver")).toBeVisible();
});

test("a contract keeps outside addresses to notify and its renewal settings", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/contracts/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E p32 support contract");
  await page.getByLabel("Starts").fill("2026-01-01");
  await page.getByLabel("Ends", { exact: true }).fill("2027-01-01");
  await page.getByLabel("Emails to notify").fill("vendor@example.test, backup@example.test");
  await page.getByLabel("Raise a request this many days before it ends").fill("14");
  await page.getByLabel("Auto-renewal").check();
  await page.getByLabel("Prolongation (months)").fill("12");
  await page.getByRole("button", { name: "Add contract" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p32 support contract" })).toBeVisible();
  await expect(page.getByText(/vendor@example.test, backup@example.test/)).toBeVisible();
  // The renewal settings are rows of the properties panel.
  await expect(page.getByText("14 days before the end", { exact: true })).toBeVisible();
  await expect(page.getByText("Yes, by 12 months", { exact: true })).toBeVisible();
});

test("a consumable that tracks batches receives stock per lot", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/assets/consumables/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E p32 toner lots");
  await page.getByLabel("Location").fill("Store B");
  await page.getByLabel(/Track batch \/ lot details/).check();
  await page.getByRole("button", { name: "Create consumable" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p32 toner lots" })).toBeVisible();
  await expect(page.getByText(/Store B/)).toBeVisible();
  // Without a lot the receipt is refused; with one, the lot appears in the batches table.
  await page.getByLabel("Quantity received").fill("5");
  await page.getByRole("button", { name: "Receive" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter the batch or lot number." })).toBeVisible();
  await page.getByLabel("Batch / lot", { exact: true }).fill("L1");
  await page.getByRole("button", { name: "Receive" }).click();
  await expect(page.getByRole("cell", { name: "L1", exact: true })).toBeVisible();
  await expect(page.getByText("5 each in stock").first()).toBeVisible();
});
