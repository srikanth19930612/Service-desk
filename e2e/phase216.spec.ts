import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 216: the request list's additional fields as a sort in Table settings and as a column of
// the list (the field is switched off at the end; global setup removes the "E2E " records).

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

async function newRequest(page: Page, subject: string, label: string, value: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
}

test("a request's additional field sorts the request list and shows as a column", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const label = `E2E P216 ${run} Seats`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/custom-fields/new");
  await page.getByLabel("Label").fill(label);
  await page.getByLabel("Key").fill(`e2e_p216_${run}`);
  await page.getByLabel("Type").selectOption("NUMBER");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: label })).toBeVisible({ timeout: 30_000 });
  try {
    const lots = `E2E P216 ${run} Lots`;
    const few = `E2E P216 ${run} Few`;
    await newRequest(page, lots, label, "40");
    await newRequest(page, few, label, "3");

    await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P216 ${run}`)}`);
    const subjects = page.locator("tbody tr").getByRole("link", { name: /E2E P216/ });
    await expect(subjects).toHaveText([few, lots]);

    // Sorted by the field, most first.
    await expect(async () => {
      await openDetails(menu(page, "table-settings"));
      await page.getByLabel("Sort by column").selectOption({ label }, { timeout: 2_000 });
      await page.getByLabel("Order", { exact: true }).selectOption("desc", { timeout: 2_000 });
      await menu(page, "table-settings").getByRole("button", { name: "Apply" }).click({ timeout: 2_000 });
      await expect(page).toHaveURL(/sort=cf\.e2e_p216/, { timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    await expect(subjects).toHaveText([lots, few]);

    // The field as a column, kept in the address.
    await expect(async () => {
      await openDetails(menu(page, "columns"));
      await menu(page, "columns").getByRole("checkbox", { name: label, exact: true }).check({ timeout: 2_000 });
      await menu(page, "columns").getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
      await expect(page).toHaveURL(/col=cf\.e2e_p216/, { timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.locator("thead")).toContainText(label);
    await expect(page.locator("tbody tr").filter({ hasText: lots })).toContainText("40");
  } finally {
    // Switched off, so later request forms do not offer it.
    await page.goto("/admin/custom-fields");
    await page.getByRole("link", { name: label }).click();
    await page.getByLabel("Active").uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/custom-fields$/);
  }
});
