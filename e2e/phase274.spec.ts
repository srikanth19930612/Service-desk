import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 274: the edit pages of problems, changes and releases ask before replacing changes made
// since they were opened, as the request's does (Phase 273). Each module's page and save are wired
// on their own, so each is tried: one tab's edit page, opened first, is refused once another tab has
// saved a new title; what was typed stays, and "Save anyway" then saves the first tab's title.

for (const kind of ["problem", "change", "release"] as const) {
  test(`a ${kind}'s edit page opened before another save asks before replacing it`, async ({ page }) => {
    test.setTimeout(180_000);
    const title = `E2E P274 ${kind} ${Date.now().toString(36).slice(-5)}`;
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/${kind}s/new`);
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByRole("button", { name: `Create ${kind}` }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
    const url = page.url().split("?")[0];

    // This tab opens Edit; another tab then saves a new title.
    await page.goto(`${url}/edit`);
    await page.getByLabel("Title", { exact: true }).fill(`${title} (A)`);
    const other = await page.context().newPage();
    await other.goto(`${url}/edit`);
    await other.getByLabel("Title", { exact: true }).fill(`${title} (B)`);
    await other.getByRole("button", { name: "Save changes" }).click();
    await expect(other.getByRole("heading", { level: 1, name: `${title} (B)` })).toBeVisible({ timeout: 30_000 });
    await other.close();

    // Saving would replace their title: refused, with what changed; what was typed stays.
    await page.getByRole("button", { name: "Save changes" }).click();
    const box = page.getByRole("region", { name: "Changed since you opened this page" });
    await expect(box).toBeVisible({ timeout: 15_000 });
    await expect(box).toContainText(`Title: changed to ${title} (B) by E2E Admin`);
    await expect(page.getByText(`This ${kind} was changed after you opened this page.`)).toBeVisible();
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue(`${title} (A)`);

    // Saved anyway: this tab's title.
    await box.getByLabel("Save anyway, replacing those changes with the values here").check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `${title} (A)` })).toBeVisible({ timeout: 30_000 });
  });
}
