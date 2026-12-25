// Phase 91: the reference's dashboard widgets in the standard layout, and the trend widget's
// period switch keeping the site filter.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the standard dashboard has the trend and SLA widgets, and the trend switches period", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard");
  for (const name of ["Requests last week", "Requests approaching SLA violation", "SLA violated requests", "Unassigned and open requests", /^Requests received in the last 20 days/]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  await expect(page.getByRole("img", { name: "Requests last week: received, overdue and completed per day" })).toBeVisible();
  await expect(page.getByRole("link", { name: "SLA violated" })).toHaveAttribute("href", "/requests?view=overdue&range=all");

  // The period menu keeps the dashboard's site filter.
  const site = page.getByLabel("Site");
  const firstSite = await site.locator("option").nth(1).getAttribute("value");
  await page.goto(`/dashboard?site=${firstSite}`);
  await page.getByLabel("Requests last week menu").click();
  await page.getByRole("link", { name: "Requests this month" }).click();
  await expect(page).toHaveURL(new RegExp(`site=${firstSite}&trend=this-month`));
  await expect(page.getByRole("heading", { name: "Requests this month" })).toBeVisible();
  await page.getByLabel("Requests this month menu").click();
  await expect(page.getByRole("link", { name: "Requests this month" })).toHaveAttribute("aria-current", "true");
  await page.getByRole("link", { name: "Requests last week" }).click();
  await expect(page.getByRole("heading", { name: "Requests last week" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/dashboard\\?site=${firstSite}$`));
});
