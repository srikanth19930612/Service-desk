// Phase 141: the release calendar. A scheduled release is a bar from its start to its end in its
// type's colour, by month or by week, with a hover card; the calendar filters by site and by
// services affected, and release types take a colour in Setup.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function newRelease(page: Page, title: string, start: string, end: string, extra: { type?: string; services?: string } = {}) {
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  if (extra.type) await page.getByLabel("Release type").selectOption({ label: extra.type });
  if (extra.services) await page.getByLabel("Services affected").fill(extra.services);
  await page.getByLabel("Scheduled start").fill(start);
  await page.getByLabel("Scheduled end").fill(end);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

test("scheduled releases show on the release calendar by month and by week", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  // Far ahead, so no other release shares the month.
  await newRelease(page, "E2E P141 Payroll upgrade", "2031-03-04T09:00", "2031-03-12T18:00", { type: "Major", services: "Payroll, HR portal" });
  await newRelease(page, "E2E P141 Wi-Fi firmware", "2031-03-11T22:00", "2031-03-11T23:30", { services: "Wireless" });

  // From the list's layout switch to the calendar, then to March 2031.
  await page.goto("/releases");
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Calendar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Release calendar" })).toBeVisible();
  await page.getByLabel("Go to month").fill("2031-03");
  await page.getByRole("button", { name: "Go" }).click();
  await expect(page.getByRole("heading", { name: "March 2031" })).toBeVisible();

  const grid = page.getByRole("region", { name: "Releases, March 2031" });
  const payroll = grid.getByRole("link", { name: /E2E P141 Payroll upgrade/ });
  // Two weeks long: drawn in both weeks it covers.
  await expect(payroll).toHaveCount(2);
  await expect(grid.getByRole("link", { name: /E2E P141 Wi-Fi firmware/ })).toHaveCount(1);
  // The bar takes the type's colour; a release with no type is grey and listed as N/A.
  await expect(payroll.first()).toHaveCSS("border-left-color", "rgb(220, 38, 38)");
  await expect(page.getByRole("list", { name: "Release types" })).toContainText("Major");
  await expect(page.getByRole("list", { name: "Release types" })).toContainText("N/A");

  // The hover card.
  await payroll.first().hover();
  const card = page.getByRole("tooltip").filter({ hasText: "E2E P141 Payroll upgrade" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Type:");
  await expect(card).toContainText("Major");

  // Filtered by the services affected.
  await page.getByLabel("Services affected").fill("payroll");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(grid.getByRole("link", { name: /E2E P141 Payroll upgrade/ }).first()).toBeVisible();
  await expect(grid.getByRole("link", { name: /E2E P141 Wi-Fi firmware/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Reset all filters" }).click();
  await expect(grid.getByRole("link", { name: /E2E P141 Wi-Fi firmware/ })).toHaveCount(1);

  // The week of 11 March holds both; the next week holds neither.
  await page.goto("/releases/calendar?view=week&date=2031-03-11");
  const week = page.getByRole("region", { name: /^Releases, / });
  await expect(week.getByRole("link", { name: /E2E P141 Payroll upgrade/ })).toHaveCount(1);
  await expect(week.getByRole("link", { name: /E2E P141 Wi-Fi firmware/ })).toHaveCount(1);
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page).toHaveURL(/date=2031-03-18/);
  await expect(page.getByRole("region", { name: /^Releases, / }).getByRole("link", { name: /E2E P141/ })).toHaveCount(0);
});

test("release types take a colour in Setup", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/lookups/release-types");
  await expect(page.getByText("the colour marks them on the release calendar")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Colour" })).toBeVisible();
});
