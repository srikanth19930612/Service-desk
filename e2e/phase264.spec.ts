import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 264: date comparisons in the request conditions, here the request list's Advanced filter on
// a date field made in Setup (switched off at the end; global setup removes "E2E " records).

async function newRequest(page: Page, subject: string, label: string, value: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
}

test("the request list's advanced filter compares a date field as days", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const label = `E2E P264 ${run} Needed by`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/custom-fields/new");
  await page.getByLabel("Label").fill(label);
  await page.getByLabel("Key").fill(`e2e_p264_${run}`);
  await page.getByLabel("Type").selectOption("DATE");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: label })).toBeVisible({ timeout: 30_000 });
  try {
    const march = `E2E P264 ${run} March`;
    const may = `E2E P264 ${run} May`;
    const july = `E2E P264 ${run} July`;
    await newRequest(page, march, label, "2026-03-05");
    await newRequest(page, may, label, "2026-05-10");
    await newRequest(page, july, label, "2026-07-20");

    // After 1 May: May and July, not March.
    await page.goto(`/requests?view=all&q=${encodeURIComponent(`E2E P264 ${run}`)}`);
    const panel = page.locator('details[data-menu="advanced"]');
    await openDetails(panel);
    await panel.getByRole("button", { name: "+ Add condition" }).click();
    await panel.getByLabel("Field", { exact: true }).selectOption({ label });
    await expect(panel.getByLabel("Operator").locator("option")).toHaveText(["is", "is not", "after", "before", "on or after", "on or before", "between", "not between", "is empty", "is not empty"]);
    await panel.getByLabel("Operator").selectOption({ label: "after" });
    await panel.getByLabel("Value", { exact: true }).fill("2026-05-01");
    await panel.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/adv=/);
    await expect(page.getByRole("link", { name: may })).toBeVisible();
    await expect(page.getByRole("link", { name: july })).toBeVisible();
    await expect(page.getByRole("link", { name: march })).toHaveCount(0);

    // Between 30 June and 1 April, given the other way round, keeps May only.
    await openDetails(panel);
    await panel.getByLabel("Operator").selectOption({ label: "between" });
    await panel.getByLabel("From", { exact: true }).fill("2026-06-30");
    await panel.getByLabel("To", { exact: true }).fill("2026-04-01");
    await panel.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("link", { name: may })).toBeVisible();
    await expect(page.getByRole("link", { name: july })).toHaveCount(0);
    await expect(page.getByRole("link", { name: march })).toHaveCount(0);

    // On or before 5 March takes the day itself.
    await openDetails(panel);
    await panel.getByLabel("Operator").selectOption({ label: "on or before" });
    await panel.getByLabel("Value", { exact: true }).fill("2026-03-05");
    await panel.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("link", { name: march })).toBeVisible();
    await expect(page.getByRole("link", { name: may })).toHaveCount(0);
  } finally {
    await page.goto("/admin/custom-fields");
    await page.getByRole("link", { name: label }).click();
    await page.getByLabel("Active").uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/custom-fields$/);
  }
});
