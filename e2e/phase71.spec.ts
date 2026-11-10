// Phase 71: one downtime entered once for several CIs, and the Downtimes tab's views.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function newCi(page: Page, name: string) {
  await page.goto("/cmdb/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("CI type").selectOption({ label: "Application" });
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return new URL(page.url()).pathname;
}

test("a downtime for two CIs is entered once and shows on both", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const web = await newCi(page, "E2E P71 Web server");
  const app = await newCi(page, "E2E P71 App server");

  await page.goto(`${app}?tab=downtimes`);
  await page.getByLabel("Description").fill("E2E P71 Switch swap");
  await page.getByLabel("Scheduled start").fill("2031-04-01T22:00");
  await page.getByLabel("Scheduled end").fill("2031-04-02T01:30");
  await page.getByLabel("CIs involved").selectOption([{ label: "E2E P71 App server" }, { label: "E2E P71 Web server" }]);
  await page.getByRole("button", { name: "Add downtime" }).click();
  await expect(page.getByText("Downtime added.")).toBeVisible();
  // Planned years ahead: outside the tab's default period (last 30 days), so look at all of them.
  await page.goto(`${app}?tab=downtimes&period=all`);
  const row = page.getByRole("row").filter({ hasText: "E2E P71 Switch swap" });
  await expect(row.getByRole("link", { name: "E2E P71 Web server" })).toBeVisible();
  await expect(row.getByRole("cell", { name: "3 h 30 min" })).toBeVisible();

  // The other CI shows the same downtime, under Scheduled and not under Completed.
  await page.goto(`${web}?tab=downtimes&period=all`);
  await expect(page.getByRole("row").filter({ hasText: "E2E P71 Switch swap" })).toBeVisible();
  await page.getByRole("navigation", { name: "Downtime views" }).getByRole("link", { name: "Scheduled (1)" }).click();
  await expect(page.getByRole("row").filter({ hasText: "E2E P71 Switch swap" })).toBeVisible();
  await page.getByRole("navigation", { name: "Downtime views" }).getByRole("link", { name: "Completed (0)" }).click();
  await expect(page.getByRole("row").filter({ hasText: "E2E P71 Switch swap" })).toHaveCount(0);
});
