import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 255: the reference's Maintenance ID Settings: each kind's prefix and the number its next
// schedule gets, forward only. The prefix is put back afterwards (numbers cannot go back).

test("maintenance ID settings save a prefix and move the next number forward only", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/maintenance-settings");
  await expect(page.getByRole("heading", { name: "Maintenance settings" })).toBeVisible();
  const prefix = () => page.getByLabel("Task maintenance ID prefix", { exact: true });
  const next = () => page.getByLabel("Task maintenance ID starts from", { exact: true });
  await expect(page.getByLabel("Request maintenance ID prefix", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Change maintenance ID starts from", { exact: true })).toBeVisible();
  const before = await prefix().inputValue();
  const shown = Number(await next().inputValue());
  expect(shown).toBeGreaterThan(0);
  try {
    await prefix().fill("JOB-");
    await next().fill(String(shown + 5));
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Maintenance ID settings saved.")).toBeVisible();
    await page.reload();
    await expect(prefix()).toHaveValue("JOB-");
    await expect(next()).toHaveValue(String(shown + 5));

    // Backwards: refused with the reason, and nothing else is saved with it.
    await prefix().fill("NOPE-");
    await next().fill(String(shown));
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/or higher: numbers only move forward, so none is used twice\./)).toBeVisible();
    await page.reload();
    await expect(prefix()).toHaveValue("JOB-");
  } finally {
    await page.goto("/admin/maintenance-settings");
    await prefix().fill(before);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Maintenance ID settings saved.")).toBeVisible();
  }
});
