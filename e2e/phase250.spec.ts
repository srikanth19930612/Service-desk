import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 250: the reference's "Request ID starts with": the number the next request gets, set forward
// only; and Log time's "Include non operational hours" starting as the request setting says.

const WORKLOG_SETTING = "Include non-operational hours in the time spent on new worklogs";

test("the next request number moves forward, and Log time follows the worklog setting", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/request-settings");
  const next = page.getByLabel("Next request number", { exact: true });
  const shown = Number(await next.inputValue());
  expect(shown).toBeGreaterThan(0);

  // Forward: set a few numbers ahead.
  const target = shown + 7;
  await next.fill(String(target));
  await page.getByRole("button", { name: "Set next number" }).click();
  await expect(page.getByText(`The next request will be number ${target}.`)).toBeVisible();

  // Behind it: refused, with the reason.
  await page.reload();
  await expect(page.getByLabel("Next request number", { exact: true })).toHaveValue(/^\d+$/);
  await page.getByLabel("Next request number", { exact: true }).fill(String(target - 1));
  await page.getByRole("button", { name: "Set next number" }).click();
  await expect(page.getByText(/or higher: numbers only move forward, so none is used twice\./)).toBeVisible();

  // The next request takes it (or a later one, should another spec raise a request meanwhile).
  const subject = `E2E P250 ${Date.now().toString(36).slice(-5)} Badge reader`;
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];
  expect(Number(url.split("/").pop())).toBeGreaterThanOrEqual(target);

  // Log time's tick box starts as the setting says, both ways.
  await page.goto("/admin/request-settings");
  const before = await page.getByLabel(WORKLOG_SETTING).isChecked();
  const general = () => page.locator("form").filter({ has: page.getByLabel(WORKLOG_SETTING) });
  try {
    for (const on of [true, false]) {
      await page.goto("/admin/request-settings");
      await page.getByLabel(WORKLOG_SETTING).setChecked(on);
      await general().getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Settings saved.").first()).toBeVisible();
      await page.goto(`${url}?tab=worklogs`);
      const box = page.locator("#log-time").getByLabel("Include non operational hours");
      if (on) await expect(box).toBeChecked();
      else await expect(box).not.toBeChecked();
    }
  } finally {
    await page.goto("/admin/request-settings");
    await page.getByLabel(WORKLOG_SETTING).setChecked(before);
    await general().getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
  }
});
