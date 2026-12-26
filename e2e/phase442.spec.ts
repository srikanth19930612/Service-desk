// Phase 442: an administrator sets the day the automatic mails to customers start from, and removes it.
// The day is far back, so that no other test's request is an old one meanwhile.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the day the mails to customers start from", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/notifications");
  const from = page.getByLabel("Mail customers about requests raised from");
  const save = page.getByRole("button", { name: "Save date" });
  await expect(from).toHaveValue("", { timeout: 60_000 });

  await from.fill("2099-01-01");
  await save.click();
  await expect(page.getByText("Choose today or an earlier day.")).toBeVisible({ timeout: 30_000 });
  await expect(from).toHaveValue("2099-01-01");

  await from.fill("2020-01-01");
  await save.click();
  await expect(page.getByText("Date saved. Older requests send customers no automatic mail.")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(from).toHaveValue("2020-01-01");

  await from.fill("");
  await save.click();
  await expect(page.getByText("Date removed. Requests of any age send mail.")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(from).toHaveValue("");
});
