// Phase 119: a person's own time zone (My account). A reminder typed for 10:00 in that zone is
// listed at 10:00, and the organisation's zone comes back afterwards.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("times are typed and shown in the person's own time zone", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const setZone = async (zone: string) => {
    await page.goto("/account");
    await page.getByLabel("My time zone").selectOption(zone);
    await page.getByRole("button", { name: "Save time zone" }).click();
    await expect(page.getByText("Time zone saved.")).toBeVisible();
  };
  await setZone("Pacific/Honolulu");
  try {
    await expect(page.getByLabel("My time zone")).toHaveValue("Pacific/Honolulu");
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await page.goto("/reminders");
    await page.getByText("New reminder", { exact: true }).click();
    await page.getByLabel("Summary").fill("E2E P119 Honolulu call");
    await page.getByLabel("Date").fill(`${day}T10:00`);
    await page.getByRole("button", { name: "Remind me", exact: true }).click();
    // Listed at 10:00 in Honolulu, not shifted to the organisation's zone.
    const row = page.getByRole("row").filter({ hasText: "E2E P119 Honolulu call" });
    await expect(row).toContainText(/10:00/);
  } finally {
    await setZone("");
  }
  // Back in the organisation's zone, the same reminder shows at a different hour.
  await page.goto("/reminders");
  await expect(page.getByRole("row").filter({ hasText: "E2E P119 Honolulu call" })).not.toContainText(/10:00/);
});
