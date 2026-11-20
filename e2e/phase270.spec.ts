// Phase 270: reminders when a change's or a release's Next review on comes. The worker sends
// them (the integration test covers who hears and when); here, the two rules in Setup >
// Notification rules: their role pickers, the hours box and its meaning, kept after a save.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const HOURS = "Notify before the review (hours)";

async function openRule(page: Page, module: "change" | "release", label: string) {
  await page.goto(`/admin/notifications?module=${module}`);
  await page.getByRole("link", { name: label, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: label })).toBeVisible();
}

test("the change and release rules remind the picked roles of a review, the hours before kept", async ({ page }) => {
  test.setTimeout(120_000);
  await asAdmin(page);

  await openRule(page, "change", "Change review due");
  await expect(page.getByText("Change roles to notify")).toBeVisible();
  await expect(page.getByText("Empty or 0: when the review time comes.")).toBeVisible();
  await expect(page.getByText("{{change.reviewAt}}", { exact: true })).toBeVisible();
  try {
    await page.getByLabel("Reviewer", { exact: true }).check();
    await page.getByLabel("Change manager", { exact: true }).check();
    await page.getByLabel(HOURS).fill("2");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Template saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(HOURS)).toHaveValue("2");
    await expect(page.getByLabel("Change manager", { exact: true })).toBeChecked();
    await expect(page.getByLabel("Reviewer", { exact: true })).toBeChecked();
  } finally {
    // Back to the defaults: the reviewer and the change owner, when the time comes.
    await openRule(page, "change", "Change review due");
    await page.getByLabel("Change manager", { exact: true }).uncheck();
    await page.getByLabel("Change owner", { exact: true }).check();
    await page.getByLabel(HOURS).fill("");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Template saved.")).toBeVisible();
  }

  await openRule(page, "release", "Release review due");
  await expect(page.getByText("Release roles to notify")).toBeVisible();
  await expect(page.getByLabel("Release manager", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Reviewer", { exact: true })).toBeVisible();
  await expect(page.getByLabel(HOURS)).toBeVisible();
  await expect(page.getByText("{{release.reviewAt}}", { exact: true })).toBeVisible();
});
