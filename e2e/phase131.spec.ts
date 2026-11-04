// Phase 131: the survey settings offer the reference's three schedules; the choice is kept, and
// the previous settings are put back afterwards.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the survey's schedule is chosen in the portal settings", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/portal-settings");
  const schedule = page.getByLabel("Send a survey");
  const every = page.getByLabel("N (requests)");
  const before = { schedule: await schedule.inputValue(), every: await every.inputValue() };
  const form = page.locator("form").filter({ has: schedule });
  try {
    await schedule.selectOption("NTH_ALL");
    await every.fill("5");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Send a survey")).toHaveValue("NTH_ALL");
    await expect(page.getByLabel("N (requests)")).toHaveValue("5");
  } finally {
    await page.goto("/admin/portal-settings");
    await page.getByLabel("Send a survey").selectOption(before.schedule);
    await page.getByLabel("N (requests)").fill(before.every);
    await page.locator("form").filter({ has: page.getByLabel("Send a survey") }).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
  }
});
