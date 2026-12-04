import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 338: Setup > Mail server settings lists the automatic senders (a monitoring system's
// noreply@ alerts) whose mail still becomes requests. The list is saved one per line, lower-cased,
// and something that is not an address or @domain is refused. The test empties the list again.

test("automatic senders that raise requests are saved from Mail server settings", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/mail-server");

  const field = page.getByLabel("Automatic senders that raise requests");
  const form = page.locator("form", { has: field });
  const save = form.getByRole("button", { name: "Save" });

  await field.fill("not an address");
  await save.click();
  await expect(form.getByText("An address, or @domain.").first()).toBeVisible({ timeout: 30_000 });

  try {
    await field.fill("Alerts@E2E-P338.test\n@E2E-Monitor.test\nalerts@e2e-p338.test");
    await save.click();
    await expect(form.getByText("Mail server settings saved.")).toBeVisible({ timeout: 30_000 });
    await page.reload();
    await expect(page.getByLabel("Automatic senders that raise requests")).toHaveValue("alerts@e2e-p338.test\n@e2e-monitor.test");
  } finally {
    await page.getByLabel("Automatic senders that raise requests").fill("");
    await page.locator("form", { has: page.getByLabel("Automatic senders that raise requests") }).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Mail server settings saved.")).toBeVisible({ timeout: 30_000 });
  }
});
