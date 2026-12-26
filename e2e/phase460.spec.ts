import { expect, test, type Page } from "@playwright/test";
import { xlsx } from "../src/lib/xlsx";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 460: customers and sites, then their service contracts, from spreadsheets in Setup > Import
// data. The check says what would happen and writes nothing; a row that is not clear is left out
// with the reason and the others go in; the same file again changes nothing.

const run = Date.now().toString(36).slice(-8);
const tag = `E2E P460 ${run}`;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const check = async (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) => {
  await page.getByLabel("Excel or CSV file").setInputFiles(file);
  await page.getByRole("button", { name: "Check file" }).click();
};
const row = (page: Page, text: string) => page.getByRole("row", { name: new RegExp(text) });

test("customers, sites and contracts come in from spreadsheets, twice without a duplicate", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/import");
  await page.getByRole("link", { name: "Customers and sites" }).click();
  await expect(page.getByText(/One row for each site/)).toBeVisible();

  // The other imports still take a CSV only.
  const csv = `Customer,Site,Address\n${tag} Traders Pvt Ltd,${tag} Pune,"Plot 4, Example Road"\n${tag} TRADERS LIMITED,${tag} Nagpur,\n,${tag} Nowhere,\n`;
  const customers = { name: "e2e-customers.csv", mimeType: "text/csv", buffer: Buffer.from(csv) };
  await check(page, customers);
  await expect(page.getByText("What the import would do. Nothing is written yet.")).toBeVisible();
  await expect(page.getByText("1 new customer and 2 new sites.")).toBeVisible();
  await expect(row(page, "Nowhere")).toContainText("Left out");
  await expect(row(page, "Nowhere")).toContainText("No customer is named.");
  await expect(row(page, "Nagpur")).toContainText(`Read as ${tag} Traders Pvt Ltd.`);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Imported 3 rows: 2 new, 0 updated, 1 left out.")).toBeVisible();

  // The contracts, from a workbook with another sheet in it.
  await page.getByRole("link", { name: "Service contracts" }).last().click();
  await expect(page.getByText(/One row for each contract/)).toBeVisible();
  const book = {
    name: "e2e-contracts.xlsx",
    mimeType: XLSX,
    buffer: Buffer.from(
      xlsx([
        { name: "Summary", headers: ["Type", "Count"], rows: [["CAMC", 2]] },
        {
          name: "Tracker",
          headers: ["S.No.", "Contract No", "Customer", "Contract name", "Site", "Type of Amc's", "AMC Start Date", "AMC End Date", "PO Value", "Billing Schedule", "Visits"],
          rows: [
            [1, `${run}_1`, `${tag} Traders`, `${tag} Pune CCTV`, `${tag} Pune`, "CAMC", day(-30), day(334), 240000, "Quarterly (After)", "Quarterly"],
            [2, `${run}_2`, `${tag} Traders`, `${tag} Nagpur`, `${tag} Nagpur`, "NCAMC", day(-30), null, 5000, null, null],
          ],
        },
      ]),
    ),
  };
  await check(page, book);
  await expect(page.getByText("1 new contract, 0 changed, 0 without a change, 1 left out.")).toBeVisible();
  await expect(page.getByText("Read from the sheet Tracker.")).toBeVisible();
  await expect(page.getByText("Columns not read: S.No.")).toBeVisible();
  await expect(row(page, `${run}_2`)).toContainText("The end date is missing.");
  // What is left out stands first.
  await expect(page.locator("tbody tr").first()).toContainText("Left out");

  // On a phone the page does not scroll sideways.
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // The reason is on the screen, not off its right edge.
  const reason = await page.getByText("The end date is missing.").filter({ visible: true }).boundingBox();
  expect(reason!.x + reason!.width).toBeLessThanOrEqual(375);
  await page.screenshot({ path: test.info().outputPath("phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: test.info().outputPath("desk.png"), fullPage: true });

  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Imported 2 rows: 1 new, 0 updated, 1 left out.")).toBeVisible();

  // The same file again.
  await check(page, book);
  await expect(page.getByText("0 new contracts, 0 changed, 1 without a change, 1 left out.")).toBeVisible();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("The file changes nothing. Nothing was imported.")).toBeVisible();

  // It is a contract like any other, and the run is in the history.
  // The next pages may be opened for the first time on a development server: give them time.
  await page.goto("/service-contracts");
  await page.getByRole("link", { name: `${tag} Pune CCTV` }).first().click();
  await expect(page.getByRole("heading", { name: new RegExp(`${tag} Pune CCTV`) })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("CMC", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await page.goto("/admin/import-history");
  await expect(row(page, "e2e-contracts.xlsx").first()).toContainText("Service contracts");
});
