// Phase 89: the data archive's exclusion conditions, and assets on requests raised by email
// (both saved through their settings forms).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const archiveForm = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Archive closed requests after (days, 0 = never)") });

test("the archive keeps its exclusion conditions, and email requests can include assets", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/request-settings");
  let form = archiveForm(page);
  const excluded = form.getByRole("group", { name: /Exclude requests/ });
  await excluded.getByRole("button", { name: "+ Add condition" }).click();
  await excluded.getByLabel("Field", { exact: true }).selectOption({ label: "Subject" });
  await excluded.getByLabel("Operator").selectOption({ label: "contains" });
  await excluded.getByLabel("Value", { exact: true }).fill("e2e-p89 keep");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.").first()).toBeVisible();
  try {
    await page.reload();
    form = archiveForm(page);
    await expect(form.getByRole("group", { name: /Exclude requests/ }).getByLabel("Value", { exact: true })).toHaveValue("e2e-p89 keep");
  } finally {
    await page.goto("/admin/request-settings");
    form = archiveForm(page);
    await form.getByRole("group", { name: /Exclude requests/ }).getByRole("button", { name: "Remove condition" }).click();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
  }

  // The portal setting saves and reads back.
  const setAssets = async (on: boolean) => {
    await page.goto("/admin/portal-settings");
    const box = page.getByLabel("Automatically include the assets of the requester when a request is created through email");
    if (on) await box.check();
    else await box.uncheck();
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
  };
  await setAssets(true);
  try {
    await page.reload();
    await expect(page.getByLabel("Automatically include the assets of the requester when a request is created through email")).toBeChecked();
  } finally {
    await setAssets(false);
  }
});
