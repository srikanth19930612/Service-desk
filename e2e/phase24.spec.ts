import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

test("a purchase order with tax and shipping is invoiced and part paid", async ({ page, browser }) => {
  await asTech(page);
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill("E2E Docking stations");
  await page.getByLabel("Line 1 description").fill("Docking station");
  await page.getByLabel("Line 1 part number").fill("DK-200");
  await page.getByLabel("Line 1 quantity").fill("4");
  await page.getByLabel("Line 1 unit price").fill("100");
  await page.getByLabel("Line 1 tax rate").fill("10");
  await page.getByLabel("Shipping cost").fill("20");
  await page.getByLabel("Billing address").fill("E2E Accounts, Head Office");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Docking stations" })).toBeVisible();
  // 4 x 100 x 1.10 = 440, + 20 shipping
  // The order total is the Total cost row under Properties.
  await expect(page.getByText("₹460.00", { exact: true })).toBeVisible();
  const url = page.url();
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("You cannot approve your own order.")).toBeVisible();

  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto(url);
  await admin.getByRole("button", { name: "Submit decision" }).click();
  await expect(admin.getByText("Approved", { exact: true }).first()).toBeVisible();
  await admin.getByRole("button", { name: "Mark as ordered" }).click();
  await expect(admin.getByRole("heading", { name: "Invoices and payments" })).toBeVisible();
  await admin.getByLabel("Invoice number").fill("E2E-INV-7");
  await admin.getByLabel("Amount", { exact: true }).fill("460");
  await admin.getByLabel("Invoice date").fill("2026-10-18");
  await admin.getByRole("button", { name: "Add invoice" }).click();
  await expect(admin.getByRole("cell", { name: "E2E-INV-7" })).toBeVisible();
  await admin.getByLabel("Paid on").fill("2026-10-19");
  await admin.getByLabel("Payment amount").fill("160");
  await admin.getByRole("button", { name: "Add payment" }).click();
  await expect(admin.getByText(/still owed ₹300\.00/)).toBeVisible();
  await ctx.close();
});
