// Phase 52: CI downtimes, Managed by, and the reference's CMDB notification rules.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("the CMDB rules pick technicians and the CI's owner or manager, with an hours box", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications?module=cmdb");
  for (const label of ["CI downtime scheduled", "CI downtime about to start", "CI downtime about to end"]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "CI downtime about to start", exact: true }).click();
  await expect(page.getByText("People to notify")).toBeVisible();
  await expect(page.getByLabel("Owned by", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Managed by", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Notify before the scheduled start (hours)")).toBeVisible();
});

test("a CI has a manager and its own downtimes", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/cmdb/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P52 Mail server");
  await page.getByLabel("CI type").selectOption({ label: "Application" });
  await page.getByRole("combobox", { name: "Managed by" }).fill("E2E Tech");
  await page.getByRole("option", { name: /E2E Tech/ }).getByRole("button").click();
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P52 Mail server" })).toBeVisible();
  await expect(page.getByText("managed by E2E Tech")).toBeVisible();

  // A 2031 downtime is outside the tab's default period (the last 30 days, Phase 123).
  await page.goto(`${new URL(page.url()).pathname}?tab=downtimes&period=all`);
  await page.getByLabel("Description").fill("E2E P52 Patch window");
  await page.getByLabel("Scheduled start").fill("2031-03-01T22:00");
  await page.getByLabel("Scheduled end").fill("2031-03-01T21:00");
  await page.getByRole("button", { name: "Add downtime" }).click();
  await expect(page.getByText("The end is before the start.")).toBeVisible();
  await page.getByLabel("Scheduled end").fill("2031-03-02T01:00");
  await page.getByRole("button", { name: "Add downtime" }).click();
  await expect(page.getByText("Downtime added.")).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "E2E P52 Patch window" });
  await expect(row.getByRole("cell", { name: "CMDB", exact: true })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  // The button goes with its row, so the table itself shows the result.
  await expect(page.getByText("No downtimes in this period.", { exact: true })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "E2E P52 Patch window" })).toHaveCount(0);
});
