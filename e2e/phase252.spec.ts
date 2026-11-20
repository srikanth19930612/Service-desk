import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 252: the reference's Privacy Settings: fields can hold PII, and with anonymizing on a
// person is anonymized from their page. A throwaway requester is used, never an E2E fixture user.

const SHOW = "Show the option to anonymize a person's data";

test("privacy settings turn on anonymizing, and a person is anonymized from their page", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // Fields offer the PII mark (custom fields are never deleted, so none is made here).
  await page.goto("/admin/custom-fields/new");
  await expect(page.getByLabel("Holds personally identifiable information (PII)")).toBeVisible();
  await page.goto("/admin/record-fields/new?module=USER");
  await expect(page.getByLabel("Holds personally identifiable information (PII)")).toBeVisible();

  await page.goto("/admin/privacy");
  await expect(page.getByRole("heading", { name: "Privacy settings" })).toBeVisible();
  const before = await page.getByLabel(SHOW).isChecked();
  const tag = Date.now().toString(36).slice(-6);
  try {
    await page.getByLabel(SHOW).setChecked(true);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Privacy settings saved.")).toBeVisible();

    // A throwaway requester.
    await page.goto("/admin/users/new?type=REQUESTER");
    await page.getByLabel("Full name", { exact: true }).fill(`E2E P252 ${tag}`);
    await page.getByLabel("Email", { exact: true }).fill(`e2e-p252-${tag}@example.com`);
    await page.getByLabel("Phone", { exact: true }).fill("0400 252 252");
    await page.getByLabel("Email an invitation to set a password").setChecked(false);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/saved=/);
    const id = new URL(page.url()).searchParams.get("saved")!;

    await page.goto(`/admin/users/${id}`);
    await expect(page.getByRole("heading", { name: "Anonymize this person" })).toBeVisible();
    await page.getByLabel("Replace the name with").fill(`E2E P252 Gone ${tag}`);
    await page.getByRole("button", { name: "Anonymize" }).click();
    await expect(page.getByText("Tick the box to confirm: this cannot be undone.")).toBeVisible();
    await page.getByLabel("I understand this cannot be undone").check();
    await page.getByRole("button", { name: "Anonymize" }).click();
    // The page turns into the anonymized view (the form and its message go with it).
    await expect(page.getByText(/This person was anonymized on/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1, name: `E2E P252 Gone ${tag}` })).toBeVisible();
    await page.reload();
    await expect(page.getByText(/This person was anonymized on/)).toBeVisible();
    await expect(page.getByText(`e2e-p252-${tag}@example.com`)).toHaveCount(0);
  } finally {
    await page.goto("/admin/privacy");
    await page.getByLabel(SHOW).setChecked(before);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Privacy settings saved.")).toBeVisible();
  }
});
