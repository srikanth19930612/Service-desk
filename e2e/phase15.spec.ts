import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function newAsset(page: Page, name: string, extra?: (p: Page) => Promise<unknown>) {
  await page.goto("/assets/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
  if (extra) await extra(page);
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return (await page.getByText(/^AST-\d+$/).first().textContent())!.trim();
}

test("an asset uses declining-balance depreciation", async ({ page }) => {
  await asAdmin(page);
  await newAsset(page, "E2E Declining laptop", async (p) => {
    await p.getByLabel("Purchase date").fill("2026-01-01");
    await p.getByLabel("Purchase cost").fill("1200");
    await p.getByLabel("Useful life (months)").fill("24");
    await p.getByLabel("Depreciation").selectOption("DECLINING_BALANCE");
  });
  // The book value is on the Financials tab, as in the reference.
  await page.goto(`${page.url().split("?")[0]}?tab=financials`);
  await expect(page.getByText(/\(declining balance \(double\)\)/)).toBeVisible();
});

test("a dynamic group collects assets by condition, and an audit checks them off", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await asAdmin(page);
  const tag = await newAsset(page, "E2E Audited laptop", (p) => p.getByLabel("Site").first().selectOption({ label: "Head Office" }));

  await page.goto("/assets/groups");
  await page.getByLabel("Group name").fill("E2E Head office kit");
  await page.getByLabel("Kind", { exact: true }).selectOption("DYNAMIC");
  await page.getByLabel("Site", { exact: true }).selectOption({ label: "Head Office" });
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Head office kit" })).toBeVisible();
  await expect(page.getByText(/This group is dynamic/)).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Audited laptop" })).toBeVisible();

  await page.goto("/assets/audits");
  await page.getByLabel("Audit name").fill("E2E Head office audit");
  await page.getByLabel("Group", { exact: true }).selectOption({ label: "E2E Head office kit" });
  await page.getByRole("button", { name: "Start audit" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Head office audit" })).toBeVisible();
  await page.getByLabel("Asset tag").fill(tag);
  await page.getByRole("button", { name: "Record as found" }).click();
  await expect(page.getByText(new RegExp(`${tag} E2E Audited laptop: found`))).toBeVisible();
  await page.getByRole("button", { name: "Close audit" }).click();
  await expect(page.getByRole("button", { name: "Close audit" })).toHaveCount(0);
  await expect(page.getByText(/· closed /)).toBeVisible();
  await page.goto(`${page.url().split("?")[0]}?show=FOUND`);
  await expect(page.getByRole("link", { name: "E2E Audited laptop" })).toBeVisible();
});

test("a CI type has its own field on the CI form", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/record-fields?module=CI");
  await page.getByRole("link", { name: "New CI field" }).click();
  await page.getByLabel("Label").fill("E2E Licence model");
  await page.getByLabel("CI type").selectOption({ label: "Application" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Licence model" })).toBeVisible();

  await page.goto("/cmdb/new");
  await page.getByLabel("Type of CI to add").selectOption({ label: "Application" });
  await page.getByRole("button", { name: "Show its fields" }).click();
  await page.getByLabel("Name", { exact: true }).fill("E2E Payroll app");
  await page.getByLabel("E2E Licence model").fill("Per user");
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Payroll app" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Additional fields" }).getByText("Per user")).toBeVisible();
});
