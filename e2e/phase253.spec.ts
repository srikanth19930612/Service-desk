import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 253: the reference's PII/ePHI Log: turning anonymizing on and off in Privacy settings is
// logged, the log shows it with who did it, and it filters and exports. No PII field is made here
// (additional fields are never deleted); exports are covered by the integration test.

const SHOW = "Show the option to anonymize a person's data";

test("the PII log records privacy changes, filters and exports", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/privacy");
  const before = await page.getByLabel(SHOW).isChecked();
  try {
    for (const on of [!before, before]) {
      await page.goto("/admin/privacy");
      await page.getByLabel(SHOW).setChecked(on);
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Privacy settings saved.")).toBeVisible();
    }
  } finally {
    await page.goto("/admin/privacy");
    if ((await page.getByLabel(SHOW).isChecked()) !== before) {
      await page.getByLabel(SHOW).setChecked(before);
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Privacy settings saved.")).toBeVisible();
    }
  }

  await page.goto("/admin/pii-log");
  await expect(page.getByRole("heading", { name: "PII log" })).toBeVisible();
  const rows = page.locator("tbody tr");
  await expect(rows.filter({ hasText: /Anonymizing people turned (on|off)/ }).first()).toBeVisible();
  await expect(rows.first()).toContainText("Privacy settings");
  // A save with nothing changed adds nothing.
  const count = await page.getByText(/^\d+ entries$/).textContent();
  await page.goto("/admin/privacy");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Privacy settings saved.")).toBeVisible();
  await page.goto("/admin/pii-log");
  await expect(page.getByText(/^\d+ entries$/)).toHaveText(count!);
  // Filters and export.
  await page.getByLabel("Filter by message").fill("Anonymizing people");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/q=Anonymizing/);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^pii-log-\d{4}-\d{2}-\d{2}\.csv$/);
});
