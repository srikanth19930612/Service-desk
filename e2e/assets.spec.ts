import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
const asOther = (page: Page) => signIn(page, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);

test("a technician assigns a laptop and the requester confirms it in the portal", async ({ page, browser }) => {
  await asTech(page);
  await page.goto("/assets/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E Laptop for requester");
  await page.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
  await page.getByLabel("Serial number").fill(`E2E-SN-${Date.now()}`);
  await page.getByRole("combobox", { name: "Assigned to" }).fill("E2E Requester");
  await page.getByRole("option", { name: /E2E Requester/ }).getByRole("button").click();
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Laptop for requester" })).toBeVisible();
  await expect(page.getByText("In use", { exact: true })).toBeVisible();
  await expect(page.getByText(/waiting for confirmation/)).toBeVisible();
  const assetUrl = page.url();

  // A colleague sees nothing of it.
  const ctx2 = await browser.newContext();
  const other = await ctx2.newPage();
  await asOther(other);
  await other.goto("/portal/assets");
  await expect(other.getByText("E2E Laptop for requester")).toHaveCount(0);
  await other.goto(assetUrl);
  await expect(other).toHaveURL(/\/portal/);
  await ctx2.close();

  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await asRequester(requester);
  await requester.goto("/portal/assets");
  const card = requester.locator("div.rounded-lg", { hasText: "E2E Laptop for requester" });
  await card.getByRole("button", { name: "Yes, I have it" }).click();
  await expect(requester.getByText("You confirmed you have it.")).toBeVisible();
  await ctx.close();

  await page.goto(assetUrl);
  await expect(page.getByText(/receipt confirmed/)).toBeVisible();
  await openActions(page);
  await page.getByRole("button", { name: "Return to store" }).click();
  await expect(page.getByText("In store", { exact: true })).toBeVisible();
  await page.goto(`${assetUrl}?tab=history`);
  await expect(page.getByText("Receipt confirmed by the user")).toBeVisible();
});

test("only asset admins see or set licence keys, and keys never reach history", async ({ page, browser }) => {
  await asTech(page);
  await page.goto("/assets/software/licenses/new");
  await expect(page.getByLabel("Licence key")).toHaveCount(0);
  await page.getByLabel("Software").selectOption({ label: "Office suite" });
  await page.getByLabel("Licence name").fill("E2E Office volume deal");
  await page.getByLabel("Seats").fill("5");
  await page.getByRole("button", { name: "Add licence" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Office volume deal" })).toBeVisible();
  const url = page.url();

  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto(`${url}/edit`);
  await expect(admin.getByLabel("Licence key")).toHaveValue("");
  await admin.getByLabel("Licence key").fill("E2E-KEY-ABCD-7788");
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "E2E Office volume deal" })).toBeVisible();
  await admin.getByText("(show)").click();
  await expect(admin.getByTestId("license-key")).toHaveText("E2E-KEY-ABCD-7788");
  await admin.goto(`${url}?tab=history`);
  await expect(admin.getByText("Licence key changed")).toBeVisible();
  await expect(admin.locator("ol")).not.toContainText("E2E-KEY-");
  await ctx.close();

  // The technician sees only the last four characters, anywhere.
  await page.goto(url);
  await expect(page.getByText("••••7788")).toBeVisible();
  expect(await page.content()).not.toContain("E2E-KEY-");
  await page.goto(`${url}/edit`);
  await expect(page.getByLabel("Licence key")).toHaveCount(0);
  await page.goto("/assets/software");
  await expect(page.getByText("••••7788")).toBeVisible();
  expect(await page.content()).not.toContain("E2E-KEY-");
});

test("a change shows which CIs its work could affect, on the change and on the CAB card", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  for (const name of ["E2E Billing database", "E2E Billing portal"]) {
    await page.goto("/cmdb/new");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("CI type").selectOption({ label: "Application" });
    await page.getByRole("button", { name: "Add CI" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  }
  // The portal depends on the database.
  await page.getByLabel("Direction").selectOption("out");
  await page.getByLabel("Relationship").selectOption({ label: "depends on / is needed by" });
  await page.getByLabel("Other CI (exact name)").fill("E2E Billing database");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("link", { name: "E2E Billing database" })).toBeVisible();
  await page.goto(`${page.url()}?tab=map`);
  await expect(page.getByRole("img", { name: "Relationship map" })).toBeVisible();

  // A board with the admin as its only member, so the admin decides.
  await page.goto("/admin/cabs/new");
  await page.getByLabel("Name").fill("E2E impact board");
  await page.getByRole("combobox", { name: "Add a member" }).fill("E2E Admin");
  await page.getByRole("option", { name: /E2E Admin/ }).getByRole("button").click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E impact board" })).toBeVisible();

  await page.goto("/changes/new");
  await page.getByLabel("Title").fill("E2E Patch the billing database");
  await page.getByLabel("Change type").selectOption({ label: "Minor" });
  await page.getByLabel("CAB", { exact: true }).selectOption({ label: "E2E impact board" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Patch the billing database" })).toBeVisible();
  const changeUrl = page.url();
  await page.goto(`${changeUrl}?tab=cis`);
  await page.getByLabel("CI name").fill("E2E Billing database");
  await page.getByRole("button", { name: "Link CI" }).click();
  await expect(page.getByTestId("impacted-cis")).toContainText("E2E Billing portal");

  await page.goto(changeUrl);
  await page.getByRole("button", { name: "Move to Planning" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Planning");
  await page.getByRole("button", { name: "Move to CAB evaluation" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("CAB evaluation");
  await page.goto("/approvals");
  const card = page.locator("div.rounded-lg", { hasText: "E2E Patch the billing database" });
  await expect(card.getByTestId("cab-impact")).toContainText("E2E Billing database");
  await expect(card.getByTestId("cab-impact")).toContainText("E2E Billing portal");
});

test("assets import from CSV with a preview first", async ({ page }) => {
  await asTech(page);
  await page.goto("/assets/import");
  const csv = "Name,Product,Tag\nE2E Imported monitor,27-inch monitor,E2E-IMP-1\nE2E Bad row,No such product,\n";
  await page.getByLabel("CSV file").setInputFiles({ name: "assets.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByText(/1 row\(s\) need fixing/)).toBeVisible();
  await expect(page.getByText(/Unknown product "No such product"/)).toBeVisible();
  await page.getByLabel("CSV file").setInputFiles({ name: "assets.csv", mimeType: "text/csv", buffer: Buffer.from(csv.split("\n").slice(0, 2).join("\n")) });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByText(/All 1 rows look fine/)).toBeVisible();
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByText("Imported 1 rows: 1 new, 0 updated.")).toBeVisible();
  await page.goto("/assets?q=E2E-IMP-1");
  await expect(page.getByRole("link", { name: "E2E Imported monitor" })).toBeVisible();
});

test("asset and CMDB admin pages render", async ({ page }) => {
  await asAdmin(page);
  for (const path of [
    "/assets",
    "/assets?view=overdue",
    "/assets/software",
    "/cmdb",
    "/admin/asset-settings",
    "/admin/lookups/product-types",
    "/admin/lookups/products",
    "/admin/lookups/vendors",
    "/admin/lookups/asset-states",
    "/admin/lookups/software",
    "/admin/lookups/ci-types",
    "/admin/lookups/ci-states",
    "/admin/lookups/relationship-types",
  ]) {
    expect((await page.goto(path))?.status(), path).toBe(200);
  }
});
