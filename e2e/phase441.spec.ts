// Phase 441: an administrator picks the colours of the mails to customers. Picking one switches them
// on; a colour that cannot be read is refused; and the organisation's own come back.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the colours of the mails to customers", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/notifications");
  const own = page.getByLabel("Use my own colours for these mails");
  const main = page.getByLabel("Banner and button");
  const save = page.getByRole("button", { name: "Save colours" });
  await expect(own).not.toBeChecked({ timeout: 60_000 });
  const organisation = await main.inputValue();

  await main.fill("#ffee00");
  await expect(own).toBeChecked();
  await save.click();
  await expect(page.getByText("Too light: white words on it would be hard to read. Pick a darker colour.")).toBeVisible({ timeout: 30_000 });
  await expect(main).toHaveValue("#ffee00");

  await main.fill("#1f0a4d");
  await page.getByLabel("Present stage").fill("#e1061a");
  await save.click();
  await expect(page.getByText("Colours saved. The next mails use them.")).toBeVisible({ timeout: 30_000 });
  await expect(own).toBeChecked();
  await expect(main).toHaveValue("#1f0a4d");
  await page.reload();
  await expect(own).toBeChecked();
  await expect(main).toHaveValue("#1f0a4d");

  await own.uncheck();
  await expect(main).toHaveValue(organisation);
  await save.click();
  await expect(page.getByText("Colours saved. The next mails use them.")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(own).not.toBeChecked();
});