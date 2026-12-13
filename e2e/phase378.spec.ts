// Phase 378: a custom dashboard's look. The administrator draws "Open requests by priority" as a
// donut instead of its bars, makes the dashboard fixed width on a teal background, and sees both on
// Home; a copy keeps the look and the chart; bars again bring the list back.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p378", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const WIDGET = "Open requests by priority";
const grid = (page: Page) => page.locator("[data-look]");

test("a custom dashboard keeps its width, background and each widget's chart", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P378 ${Date.now().toString(36)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard/custom/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create dashboard" }).click();
  await expect(page.getByRole("status")).toContainText("Dashboard created");
  const editUrl = page.url();

  await page.getByRole("group", { name: "Add a widget" }).getByLabel("Widget").selectOption({ label: WIDGET });
  await page.getByRole("button", { name: "Add widget" }).click();
  // A widget that counts by category offers the switch, starting on its own chart.
  await expect(page.getByLabel(`Chart of ${WIDGET}`)).toHaveValue("bars");
  await page.getByRole("group", { name: "Add a widget" }).getByLabel("Widget").selectOption({ label: "Unassigned and open requests" });
  await page.getByRole("button", { name: "Add widget" }).click();
  // A part against its whole does not. (Wait for it to be added first: the page is drawn again,
  // and choices made before that would be lost.)
  await expect(page.getByRole("button", { name: "Remove Unassigned and open requests" })).toBeVisible();
  await expect(page.getByLabel("Chart of Unassigned and open requests")).toHaveCount(0);

  await page.getByLabel(`Chart of ${WIDGET}`).selectOption("donut");
  await page.getByLabel("Fixed: centred, at most 1,200 pixels").check();
  await page.getByLabel("Background").selectOption({ label: "Teal" });
  await page.getByRole("button", { name: "Save and view" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);

  await expect(grid(page)).toHaveAttribute("data-look", "fixed teal");
  await expect(grid(page)).toHaveClass(/max-w-\[75rem\]/);
  await expect(grid(page)).toHaveClass(/bg-teal-100/);
  await expect(page.getByRole("img", { name: WIDGET })).toBeVisible();
  await expect(page.getByRole("list", { name: WIDGET })).toHaveCount(0);
  const dashboard = new URL(page.url()).searchParams.get("dashboard")!;

  // A copy keeps the look and the chart.
  await page.goto(`/dashboard/custom/new?from=${encodeURIComponent(dashboard)}`);
  await page.getByLabel("Name").fill(`${name} copy`);
  await page.getByRole("button", { name: "Create dashboard" }).click();
  await expect(page.getByRole("status")).toContainText("Dashboard created");
  await expect(page.getByLabel(`Chart of ${WIDGET}`)).toHaveValue("donut");
  await expect(page.getByLabel("Fixed: centred, at most 1,200 pixels")).toBeChecked();
  await expect(page.getByLabel("Background")).toHaveValue("teal");

  // Back on the first: bars again, fluid, no background.
  await page.goto(editUrl);
  await page.getByLabel(`Chart of ${WIDGET}`).selectOption("bars");
  await page.getByLabel("Fluid: the page's width").check();
  await page.getByLabel("Background").selectOption({ label: "None" });
  await page.getByRole("button", { name: "Save and view" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
  await expect(grid(page)).toHaveAttribute("data-look", "fluid none");
  await expect(grid(page)).not.toHaveClass(/bg-teal-100|max-w-\[75rem\]/);
  await expect(page.getByRole("list", { name: WIDGET })).toBeVisible();
  await expect(page.getByRole("img", { name: WIDGET })).toHaveCount(0);
});
