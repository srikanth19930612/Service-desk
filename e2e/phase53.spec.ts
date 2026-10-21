// Phase 53: the reference's purchase notification rules, and orders raised for service requests.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

test("the purchase rules list the reference's events", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications?module=purchase");
  for (const label of [
    "Purchase order overdue",
    "Order for a request rejected",
    "Order for a request received",
    "Order for a request partly received",
    "Order for a request canceled",
    "Purchase order received",
    "Purchase order closed",
    "Purchase order approved or rejected",
  ]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
});

test("a purchase order is linked to the service request it is for, and shows on the request", async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await asRequester(requester);
  await requester.goto("/portal/catalog?q=install");
  await requester.getByRole("link", { name: /Install software/ }).click();
  await requester.getByLabel("Subject *").fill("E2E P53 Diagram editor");
  await requester.getByLabel("Software name and version *").fill("Diagram editor 4.2");
  await requester.getByLabel("Do you already have a licence? *").selectOption("no");
  await requester.getByRole("button", { name: "Submit request" }).click();
  await expect(requester.getByText(/your request .* has been received/)).toBeVisible();
  const number = requester.url().match(/requests\/(\d+)/)![1];
  await ctx.close();

  await asAdmin(page);
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill("E2E P53 Diagram editor licence");
  await page.getByLabel("Line 1 description").fill("Diagram editor licence");
  await page.getByLabel("Line 1 quantity").fill("1");
  await page.getByLabel("Line 1 unit price").fill("120");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P53 Diagram editor licence" })).toBeVisible();
  const poUrl = new URL(page.url()).pathname;
  await page.getByLabel("Service request number").fill(number);
  await page.getByRole("button", { name: "Link", exact: true }).click();
  // The form gives way to the linked request.
  await expect(page.getByRole("link", { name: new RegExp(`-${number}$`) })).toBeVisible();
  await page.goto(`${poUrl}?tab=history`);
  await expect(page.getByText("Service request linked")).toBeVisible();

  await page.goto(`/requests/${number}`);
  const orders = page.getByRole("list", { name: "Purchase orders" });
  await expect(orders.getByRole("link")).toHaveAttribute("href", poUrl);
});
