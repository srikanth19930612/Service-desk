// Phase 79: the Tech Availability Chart (a month per technician), its filters, and a day's
// "View details" and "Mark unavailability".
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the availability chart shows a month, filters technicians and opens a day", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/scheduler?tab=team");
  const chart = page.getByRole("table", { name: "Technician availability" });
  await expect(chart).toBeVisible();
  await expect(page.getByText("Legend:")).toBeVisible();
  await expect(chart.getByRole("rowheader", { name: /E2E Admin/ })).toBeVisible();

  // Next month, then narrow to one technician.
  await page.getByRole("link", { name: "Next month →" }).click();
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/);
  await page.getByRole("link", { name: "This month" }).click();
  await page.getByRole("combobox", { name: "Technician", exact: true }).selectOption({ label: "E2E Admin" });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(/technician=/);
  await expect(chart.getByRole("rowheader")).toHaveCount(1);

  // The 15th: View details lists the requests due that day, Mark unavailability fills the leave form.
  const cell = chart.locator('td[data-day$="-15"]');
  const day = await cell.getAttribute("data-day");
  await cell.locator("summary").click();
  await cell.getByRole("link", { name: "View details" }).click();
  await expect(page).toHaveURL(new RegExp(`/requests\\?technician=.+&due=${day}`));
  await expect(page.getByRole("link", { name: "Clear the due day filter" })).toBeVisible();

  await page.goBack();
  await cell.locator("summary").click();
  await cell.getByRole("link", { name: "Mark unavailability" }).click();
  await expect(page).toHaveURL(/\/admin\/leave\?userId=/);
  await expect(page.locator('select[name="userId"] option:checked')).toHaveText("E2E Admin");
  await expect(page.locator('input[name="startsAt"]')).toHaveValue(`${day}T00:00`);

  // The week view is still there.
  await page.goto("/scheduler?tab=team&mode=week");
  await expect(page.getByRole("link", { name: "Next week →" })).toBeVisible();
});
