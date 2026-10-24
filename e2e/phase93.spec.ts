// Phase 93: Report settings change how reports show dates, empty values and links; restored
// to what they were afterwards.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const FIELDS = ["Small text", "Large text (subjects, titles, descriptions)", "Date", "Number", "Replace empty value as", "Cell width", "Cell height", "Format", "Group date format"];
const TABULAR = "/reports/new?dataset=requests&type=tabular&period=all&col=ref&col=technician&col=createdAt";
const SUMMARY = "/reports/new?dataset=requests&type=summary&period=all&groupBy=technician";

async function save(page: Page, values: Record<string, string>, links: boolean) {
  await page.goto("/reports/settings");
  for (const [label, v] of Object.entries(values)) await page.getByLabel(label, { exact: true }).fill(v);
  await page.getByLabel("Disable links in report").setChecked(!links);
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText("Report settings saved.")).toBeVisible();
}

test("report settings change dates, empty values and links in reports", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/reports");
  await page.getByRole("link", { name: "Report settings" }).click();
  await expect(page.getByRole("heading", { name: "Report settings" })).toBeVisible();
  const before: Record<string, string> = {};
  for (const f of FIELDS) before[f] = await page.getByLabel(f, { exact: true }).inputValue();
  const linksBefore = !(await page.getByLabel("Disable links in report").isChecked());

  // A symbol reports do not know is refused.
  await page.getByLabel("Format", { exact: true }).fill("YYYY-MM-dd");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText('"YYYY" is not a date format symbol. Put words in single quotes.')).toBeVisible();

  try {
    await save(page, { Format: "dd/MM/yyyy 'at' HH:mm", "Group date format": "dd/MM", "Replace empty value as": "E2E nobody" }, false);
    await page.goto(TABULAR);
    const table = page.getByRole("table");
    await expect(table.getByRole("cell", { name: /^\d{2}\/\d{2}\/\d{4} at \d{2}:\d{2}$/ }).first()).toBeVisible();
    await expect(table.getByRole("cell", { name: "E2E nobody", exact: true }).first()).toBeVisible();
    await expect(table.getByRole("link")).toHaveCount(0);
    // Records without a technician are grouped under the same words.
    await page.goto(SUMMARY);
    await expect(page.getByRole("table").getByRole("cell", { name: "E2E nobody", exact: true })).toBeVisible();
  } finally {
    await save(page, before, linksBefore);
  }
  await page.goto(TABULAR);
  await expect(page.getByRole("table").getByRole("link").first()).toBeVisible();
});
