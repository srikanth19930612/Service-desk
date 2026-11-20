import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 224: number comparisons in the request conditions, here the request list's Advanced filter
// on a number field made in Setup (switched off at the end; global setup removes "E2E " records).

async function newRequest(page: Page, subject: string, label: string, value: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
}

test("the request list's advanced filter compares a number field as a number", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const label = `E2E P224 ${run} Seats`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/custom-fields/new");
  await page.getByLabel("Label").fill(label);
  await page.getByLabel("Key").fill(`e2e_p224_${run}`);
  await page.getByLabel("Type").selectOption("NUMBER");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: label })).toBeVisible({ timeout: 30_000 });
  try {
    const few = `E2E P224 ${run} Few`;
    const dozen = `E2E P224 ${run} Dozen`;
    const lots = `E2E P224 ${run} Lots`;
    await newRequest(page, few, label, "3");
    await newRequest(page, dozen, label, "12");
    await newRequest(page, lots, label, "120");

    // Greater than 9, as numbers ("12" and "120", not "3").
    await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P224 ${run}`)}`);
    const panel = page.locator('details[data-menu="advanced"]');
    await openDetails(panel);
    await panel.getByRole("button", { name: "+ Add condition" }).click();
    await panel.getByLabel("Field", { exact: true }).selectOption({ label });
    await expect(panel.getByLabel("Operator").locator("option")).toHaveText(["is", "is not", "greater than", "less than", "greater than or equal to", "less than or equal to", "between", "not between", "is empty", "is not empty"]);
    await panel.getByLabel("Operator").selectOption({ label: "greater than" });
    await panel.getByLabel("Value", { exact: true }).fill("9");
    await panel.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/adv=/);
    await expect(page.getByRole("link", { name: dozen })).toBeVisible();
    await expect(page.getByRole("link", { name: lots })).toBeVisible();
    await expect(page.getByRole("link", { name: few })).toHaveCount(0);

    // Between 100 and 10, given the other way round, keeps the dozen only.
    await openDetails(panel);
    await panel.getByLabel("Operator").selectOption({ label: "between" });
    await panel.getByLabel("From", { exact: true }).fill("100");
    await panel.getByLabel("To", { exact: true }).fill("10");
    await panel.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("link", { name: dozen })).toBeVisible();
    await expect(page.getByRole("link", { name: lots })).toHaveCount(0);
    await expect(page.getByRole("link", { name: few })).toHaveCount(0);

    // "Is" finds the number itself.
    await openDetails(panel);
    await panel.getByLabel("Operator").selectOption({ label: "is" });
    await panel.getByLabel("Value", { exact: true }).fill("120");
    await panel.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("link", { name: lots })).toBeVisible();
    await expect(page.getByRole("link", { name: dozen })).toHaveCount(0);
  } finally {
    await page.goto("/admin/custom-fields");
    await page.getByRole("link", { name: label }).click();
    await page.getByLabel("Active").uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/custom-fields$/);
  }
});
