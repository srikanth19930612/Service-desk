import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("an admin adds a mail filter rule, special hours and imports sites", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await asAdmin(page);
  await page.goto("/admin/mail-filter");
  await page.getByLabel("Match").selectOption("DOMAIN");
  await page.getByLabel("Value").fill("e2e-newsletters.example");
  await page.getByLabel("Note (optional)").fill("E2E marketing mail");
  await page.getByRole("button", { name: "Add rule" }).click();
  await expect(page.getByRole("cell", { name: "e2e-newsletters.example" })).toBeVisible();
  await page.getByRole("row", { name: /e2e-newsletters/ }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("cell", { name: "e2e-newsletters.example" })).toHaveCount(0);

  await page.goto("/admin/operational-hours");
  await page.locator("table a").first().click();
  await page.getByLabel("Date", { exact: true }).fill("2031-12-31");
  await page.getByLabel("Opens").fill("09:00");
  await page.getByLabel("Closes").fill("13:00");
  await page.getByLabel("Note").fill("E2E half day");
  await page.getByRole("button", { name: "Save special hours" }).click();
  const row = page.getByRole("row", { name: /31 Dec 2031/ });
  await expect(row).toContainText("09:00–13:00");
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);

  await page.goto("/admin/import?module=sites");
  const csv = "name,description,time zone\nE2E Imported Site,From the wizard,Asia/Kolkata\n";
  await page.getByLabel("CSV file").setInputFiles({ name: "e2e-sites.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByText("All 1 rows look fine. Press Import to write them.")).toBeVisible();
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByText("Imported 1 rows: 1 new, 0 updated.")).toBeVisible();
  await page.goto("/admin/import-history");
  await expect(page.getByRole("cell", { name: "e2e-sites.csv" })).toBeVisible();

  await page.goto("/admin/slas/new");
  await expect(page.getByLabel(/Including weekends/)).toBeVisible();
});
