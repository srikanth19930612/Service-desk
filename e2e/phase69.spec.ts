// Phase 69: purchase default values (tax on shipping) and a technician's approval limit.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function setTaxShipping(page: Page, on: boolean) {
  await page.goto("/admin/operations-settings");
  const box = page.getByLabel(/^Tax shipping/);
  if (on) await box.check();
  else await box.uncheck();
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
}

test("an order created with tax on shipping taxes its shipping", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  await setTaxShipping(page, true);
  try {
    await page.goto("/purchases/new");
    await page.getByLabel("Title").fill("E2E P69 Courier boxes");
    await page.getByLabel("Line 1 description").fill("Boxes");
    await page.getByLabel("Line 1 quantity").fill("1");
    await page.getByLabel("Line 1 unit price").fill("100");
    await page.getByLabel("Shipping cost").fill("50");
    await page.getByLabel("Sales tax %").fill("10");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "E2E P69 Courier boxes" })).toBeVisible();
    await expect(page.getByText(/Sales tax \(incl\. shipping\)/)).toBeVisible();
  } finally {
    await setTaxShipping(page, false);
  }
});

test("a technician's purchase approval limit is saved", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/users?q=E2E%20Tech");
  await page.getByRole("link", { name: "E2E Tech", exact: true }).first().click();
  await page.getByLabel("Up to").check();
  await page.getByLabel("Approval limit amount").fill("500");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/users\?/);
  await page.goto("/admin/users?q=E2E%20Tech");
  await page.getByRole("link", { name: "E2E Tech", exact: true }).first().click();
  await expect(page.getByLabel("Approval limit amount")).toHaveValue("500");
  await page.getByLabel("Unlimited").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/users\?/);
});
