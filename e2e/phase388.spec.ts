// Phase 388: columns, tables, lines and areas on a custom dashboard. The administrator draws "Open
// requests by mode" as a table and "Requests received in the last 20 days" as an area; a count by
// category offers no line or area; on Home the table's counts open the request list, and the area
// is drawn under its line. Bars and columns again bring the widgets' own charts back.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p388", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const MODE = "Open requests by mode";
const RECEIVED = "Requests received in the last 20 days";

test("a custom dashboard draws a count by category as a table and a count per day as an area", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P388 ${Date.now().toString(36)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard/custom/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create dashboard" }).click();
  await expect(page.getByRole("status")).toContainText("Dashboard created");
  const editUrl = page.url();

  for (const label of [MODE, RECEIVED]) {
    await page.getByRole("group", { name: "Add a widget" }).getByLabel("Widget").selectOption({ label });
    await page.getByRole("button", { name: "Add widget" }).click();
    await expect(page.getByRole("button", { name: `Remove ${label}` })).toBeVisible();
  }
  // A count by category: donut, bars, columns and table; never a line or an area.
  const modeChart = page.getByLabel(`Chart of ${MODE}`);
  await expect(modeChart).toHaveValue("donut");
  await expect(modeChart.locator("option")).toHaveText(["Donut", "Bars", "Columns", "Table"]);
  // A count per day: columns, line, area and table.
  const receivedChart = page.getByLabel(`Chart of ${RECEIVED}`);
  await expect(receivedChart).toHaveValue("columns");
  await expect(receivedChart.locator("option")).toHaveText(["Columns", "Line", "Area", "Table"]);

  await modeChart.selectOption("table");
  await receivedChart.selectOption("area");
  await page.getByRole("button", { name: "Save and view" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);

  // The table: a row per mode, its count opening the request list, and the total.
  const table = page.getByRole("table", { name: MODE });
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveText(["Name", "Count", "Share"]);
  await expect(table.getByRole("rowheader", { name: "Total" })).toBeVisible();
  const first = table.locator("tbody a").first();
  await expect(first).toHaveAttribute("aria-label", /: \d+$/);
  await expect(first).toHaveAttribute("href", /^\/requests\?/);
  // The area: a wash under the line, no legend for one series.
  const area = page.getByRole("img", { name: "Requests received per day" });
  await expect(area).toBeVisible();
  await expect(area.locator("polygon[data-area]")).toHaveCount(1);

  // Back to their own charts.
  await page.goto(editUrl);
  await page.getByLabel(`Chart of ${MODE}`).selectOption("donut");
  await page.getByLabel(`Chart of ${RECEIVED}`).selectOption("columns");
  await page.getByRole("button", { name: "Save and view" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
  await expect(page.getByRole("table", { name: MODE })).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Requests received per day" }).locator("polygon[data-area]")).toHaveCount(0);
});
