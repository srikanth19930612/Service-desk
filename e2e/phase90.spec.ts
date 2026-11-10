// Phase 90: Setup > Mail addresses and Mail server settings (reply-back name, Reply-To, incoming
// options), all restored afterwards.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const ALIAS = "e2e-p90-help@example.com";

async function saveServer(page: Page, name: string, replyTo: string, unknown: boolean, disable: boolean) {
  await page.goto("/admin/mail-server");
  await page.getByLabel("Reply back name").fill(name);
  await page.getByLabel("Reply-To address").selectOption(replyTo);
  await page.getByLabel("Accept emails from unknown users").setChecked(unknown);
  await page.getByLabel("Disable new request creation through email").setChecked(disable);
  // The reply-back form's own Save (the server forms have theirs).
  await page.locator("form").filter({ has: page.getByLabel("Reply back name") }).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Mail server settings saved.")).toBeVisible();
}

async function removeAlias(page: Page) {
  await page.getByRole("button", { name: `Remove ${ALIAS}` }).click();
  await expect(page.getByRole("cell", { name: ALIAS, exact: true })).toHaveCount(0);
}

test("mail addresses and mail server settings save and read back", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/mail-server");
  await expect(page.getByRole("heading", { name: "Mail server settings" })).toBeVisible();
  const unknown = await page.getByLabel("Accept emails from unknown users").isChecked();
  const disabled = await page.getByLabel("Disable new request creation through email").isChecked();

  await page.goto("/admin/mail-addresses");
  // Left over from a failed run.
  if (await page.getByRole("button", { name: `Remove ${ALIAS}` }).count()) await removeAlias(page);
  await page.getByLabel("Email address").fill(ALIAS);
  await page.getByRole("button", { name: "Add address" }).click();
  await expect(page.getByRole("cell", { name: ALIAS, exact: true })).toBeVisible();
  try {
    await saveServer(page, "E2E Help Desk", ALIAS, !unknown, !disabled);
    await page.reload();
    await expect(page.getByLabel("Reply back name")).toHaveValue("E2E Help Desk");
    await expect(page.getByLabel("Reply-To address")).toHaveValue(ALIAS);
    await expect(page.getByLabel("Accept emails from unknown users")).toBeChecked({ checked: !unknown });
    await expect(page.getByLabel("Disable new request creation through email")).toBeChecked({ checked: !disabled });
    // The request settings page shows the same option.
    await page.goto("/admin/request-settings");
    await expect(page.getByLabel("Create new requests from incoming email")).toBeChecked({ checked: disabled });

    // The Reply-To address cannot be removed.
    await page.goto("/admin/mail-addresses");
    await expect(page.getByText("Reply-To", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: `Remove ${ALIAS}` }).click();
    await expect(page.getByText("Choose another Reply-To address first.")).toBeVisible();
  } finally {
    await saveServer(page, "", "", unknown, disabled);
    await page.goto("/admin/mail-addresses");
    await removeAlias(page);
  }
});
