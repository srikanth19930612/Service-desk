import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 251: the reference's Approval Reminder Settings: remind on N consecutive operational days,
// once no action is taken for more than so many operational days, at an hour and a quarter hour.

const DAYS = "Remind pending approvers on this many consecutive operational days (0 = never)";
const WAIT = "When no action is taken for more than (operational days)";

test("approval reminder settings save the wait, the days and the time", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/request-settings");
  const form = () => page.locator("form").filter({ has: page.getByLabel("Reminder minute", { exact: true }) });
  const fields = () => ({
    days: page.getByLabel(DAYS, { exact: true }),
    wait: page.getByLabel(WAIT, { exact: true }),
    hour: page.getByLabel("Reminder hour", { exact: true }),
    minute: page.getByLabel("Reminder minute", { exact: true }),
  });
  await expect(page.getByText("Operational days are working days that are not holidays")).toBeVisible();
  const before = { days: await fields().days.inputValue(), wait: await fields().wait.inputValue(), hour: await fields().hour.inputValue(), minute: await fields().minute.inputValue() };
  // The reference's choices: a wait of 1 to 9 days, minutes in quarter hours.
  await expect(fields().wait.locator("option")).toHaveText(["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
  await expect(fields().minute.locator("option")).toHaveText(["00", "15", "30", "45"]);
  try {
    await fields().days.fill("3");
    await fields().wait.selectOption("2");
    await fields().hour.selectOption("10");
    await fields().minute.selectOption("45");
    await form().getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
    await page.reload();
    await expect(fields().days).toHaveValue("3");
    await expect(fields().wait).toHaveValue("2");
    await expect(fields().hour).toHaveValue("10");
    await expect(fields().minute).toHaveValue("45");
  } finally {
    await page.goto("/admin/request-settings");
    await fields().days.fill(before.days);
    await fields().wait.selectOption(before.wait);
    await fields().hour.selectOption(before.hour);
    await fields().minute.selectOption(before.minute);
    await form().getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
  }
});
