import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 222: the request list's column search row has a box for each additional field column (the
// field is switched off at the end; global setup removes the "E2E " records).

async function newRequest(page: Page, subject: string, label: string, value: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
}

test("an additional field column is searched in the request list's column search row", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const label = `E2E P222 ${run} Region`;
  const key = `e2e_p222_${run}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/custom-fields/new");
  await page.getByLabel("Label").fill(label);
  await page.getByLabel("Key").fill(key);
  await page.getByLabel("Type").selectOption("TEXT");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: label })).toBeVisible({ timeout: 30_000 });
  try {
    const north = `E2E P222 ${run} Printer`;
    const south = `E2E P222 ${run} Scanner`;
    await newRequest(page, north, label, "North wing");
    await newRequest(page, south, label, "South annex");

    // The field as a column of the list, beside the Status column.
    await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P222 ${run}`)}&col=status&col=cf.${key}`);
    const subjects = page.locator("tbody tr").getByRole("link", { name: /E2E P222/ });
    await expect(subjects).toHaveCount(2, { timeout: 30_000 });

    // Its box in the column search row: the words in any case.
    await page.getByRole("button", { name: "Search in columns" }).click();
    await page.getByRole("textbox", { name: `Search ${label}` }).fill("NORTH");
    await page.locator("tr[data-column-search]").getByRole("button", { name: "Go" }).click();
    await expect(page).toHaveURL(new RegExp(`cs_cf\\.${key}=NORTH`));
    await expect(subjects).toHaveText([north]);
    // The search, the view and the columns stay together; the box shows what was searched.
    await expect(page).toHaveURL(/col=cf\./);
    await expect(page.getByRole("textbox", { name: `Search ${label}` })).toHaveValue("NORTH");

    // With the list's own Subject box too: both must match.
    await page.getByRole("textbox", { name: "Search Subject" }).fill("Scanner");
    await page.locator("tr[data-column-search]").getByRole("button", { name: "Go" }).click();
    await expect(page).toHaveURL(/cs_subject=Scanner/);
    await expect(subjects).toHaveCount(0);

    // Clear takes every box off.
    await page.locator("tr[data-column-search]").getByRole("link", { name: "Clear" }).click();
    await expect(page).not.toHaveURL(/cs_/);
    await expect(subjects).toHaveCount(2);
  } finally {
    // Switched off, so later request forms do not offer it.
    await page.goto("/admin/custom-fields");
    await page.getByRole("link", { name: label }).click();
    await page.getByLabel("Active").uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/custom-fields$/);
  }
});
