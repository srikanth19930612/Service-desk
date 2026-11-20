import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 259: the reference's user-specific delegation for requests: an administrator sets a backup
// technician on the Delegation page. The period is next year, so nothing is handed over meanwhile,
// and the backup is removed afterwards.

test("an administrator sets a backup technician for next year and removes it", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/delegation");
  await expect(page.getByRole("heading", { name: "Backup technicians" })).toBeVisible();
  const year = new Date().getFullYear() + 1;
  const row = () => page.getByRole("row").filter({ hasText: "E2E Tech" }).filter({ hasText: "E2E Editor" });
  try {
    await page.getByLabel("Technician", { exact: true }).selectOption({ label: "E2E Tech" });
    await page.getByLabel("Backup technician", { exact: true }).selectOption({ label: "E2E Editor" });
    await page.getByLabel("From", { exact: true }).fill(`${year}-03-02T09:00`);
    await page.getByLabel("Until", { exact: true }).fill(`${year}-03-06T18:00`);
    await page.getByRole("button", { name: "Set backup" }).click();
    await expect(page.getByText(/^Backup set\./)).toBeVisible();
    await page.reload();
    await expect(row()).toHaveCount(1);
  } finally {
    await page.goto("/admin/delegation");
    if (await row().count()) {
      await row().getByRole("button", { name: "Remove" }).click();
      await expect(row()).toHaveCount(0);
    }
  }
});