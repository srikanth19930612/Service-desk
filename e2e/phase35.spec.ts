import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

async function asAdmin(page: Page) {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  page.on("dialog", (d) => d.accept());
}

async function newChange(page: Page, title: string) {
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return page.url();
}

test("licence types and services are set up, and services go on purchase order lines", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/lookups/license-types");
  await expect(page.getByRole("heading", { level: 1, name: "Software licence types" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Enterprise (Perpetual)" })).toBeVisible();
  await page.goto("/admin/lookups/services/new");
  await page.getByLabel("Name").fill("E2E Cabling work");
  await page.getByLabel("Service type").selectOption({ label: "Labour" });
  await page.getByLabel("Cost").fill("120");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Cabling work" })).toBeVisible();

  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill("E2E Cabling for the new floor");
  await page.getByLabel("Line 1 product").selectOption({ label: "E2E Cabling work" });
  await page.getByLabel("Line 1 quantity").fill("4");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Cabling for the new floor" })).toBeVisible();
  await expect(page.getByText("E2E Cabling work (service)")).toBeVisible();
  const first = page.url();
  await openActions(page);
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page).not.toHaveURL(first);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Cabling for the new floor" })).toBeVisible();
  await expect(page.getByText("E2E Cabling work (service)")).toBeVisible();
});

test("purchase defaults and the contract request template are in the operations settings", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/operations-settings");
  await expect(page.getByText("Purchase order default values")).toBeVisible();
  for (const label of ["Sales tax %", "Signing authority", "Shipping address", "Billing address", "Terms and conditions", "Request template for contract expiry"]) {
    await expect(page.getByLabel(label)).toBeVisible();
  }
});

test("changes link to changes and can be copied; releases take sub releases", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  const second = await newChange(page, "E2E p35 second change");
  const secondNumber = second.match(/(\d+)$/)![1];
  const first = await newChange(page, "E2E p35 first change");
  await page.goto(`${first}?tab=links`);
  await page.getByLabel("Child changes").fill(secondNumber);
  await page.getByRole("button", { name: "Attach child changes" }).click();
  await expect(page.getByRole("cell", { name: "E2E p35 second change" })).toBeVisible();
  await page.goto(first);
  await openActions(page);
  await page.getByRole("button", { name: "Copy change" }).click();
  await expect(page).not.toHaveURL(first);
  await expect(page.getByRole("heading", { level: 1, name: "E2E p35 first change" })).toBeVisible();

  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E p35 parent release");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p35 parent release" })).toBeVisible();
  const parentNumber = page.url().match(/(\d+)$/)![1];
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E p35 sub release");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p35 sub release" })).toBeVisible();
  await page.goto(`${page.url()}?tab=sub`);
  await page.getByLabel("Parent release number").fill(parentNumber);
  await page.getByRole("button", { name: "Set parent" }).click();
  await expect(page.getByRole("link", { name: /E2E p35 parent release/ })).toBeVisible();
});

test("an asset can be copied, marked loanable and raise a request", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/assets/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E p35 laptop");
  await page.getByLabel("Product", { exact: true }).selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
  await page.getByRole("button", { name: /Add asset|Save|Create asset/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p35 laptop" })).toBeVisible();
  const assetUrl = page.url();
  await expect(page.getByText("Age", { exact: true })).toBeVisible();
  await openActions(page);
  await page.getByRole("button", { name: "Mark as loanable" }).click();
  await expect(page.getByText("Loanable", { exact: true })).toBeVisible();
  // The menu can still be open after the action above.
  await openActions(page);
  await page.getByRole("link", { name: "New request" }).click();
  await expect(page.getByLabel("Subject *")).toHaveValue(/Issue with E2E p35 laptop/);
  await expect(page.getByText(/will be linked to the request/)).toBeVisible();
  await page.goto(assetUrl);
  await openActions(page);
  await page.getByRole("link", { name: "Copy asset" }).click();
  await page.getByLabel("Names of the copies").fill("E2E p35 laptop copy");
  await page.getByRole("button", { name: "Create copies" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E p35 laptop copy" })).toBeVisible();
});

test("banner announcements show across the console and count views", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/announcements/new");
  await page.getByLabel("Title").fill("E2E p35 network maintenance");
  await page.getByLabel("Message").fill("The network is down from 22:00.");
  await page.getByLabel(/Show as a banner/).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/admin\/announcements$/);
  await page.goto("/");
  const banner = page.getByRole("region", { name: "Announcements", exact: true });
  await banner.getByRole("link", { name: "E2E p35 network maintenance" }).click();
  await expect(page.getByText("1 view")).toBeVisible();
});
