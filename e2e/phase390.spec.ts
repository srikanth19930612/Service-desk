// Phase 390: four widths and moving a widget. The administrator puts "Open requests by mode" on a
// custom dashboard at one third and "My summary" at half (one third is not offered for a row of
// numbers); on Home the first takes two of the grid's six columns and the summary's tiles wrap inside
// it. Then the widget is moved, with its width, to a second dashboard of theirs.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p390", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const MODE = "Open requests by mode";
const SUMMARY = "My summary";

async function create(page: Page, name: string) {
  await page.goto("/dashboard/custom/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create dashboard" }).click();
  await expect(page.getByRole("status")).toContainText("Dashboard created");
  return page.url();
}

async function add(page: Page, label: string, width: string) {
  const adding = page.getByRole("group", { name: "Add a widget" });
  await adding.getByLabel("Widget").selectOption({ label });
  await adding.getByLabel("Width").selectOption({ label: width });
  await page.getByRole("button", { name: "Add widget" }).click();
  await expect(page.getByRole("button", { name: `Remove ${label}` })).toBeVisible();
}

test("a widget at one third, a row of numbers at half, and a widget moved to another dashboard", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const run = Date.now().toString(36);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const second = `E2E P390 ${run} second`;
  await create(page, second);
  const first = `E2E P390 ${run} first`;
  const firstUrl = await create(page, first);

  await add(page, MODE, "One third");
  await add(page, SUMMARY, "One third");
  // A row of numbers is half width at least: asked for one third, it is half, and one third is not offered.
  await expect(page.getByLabel(`Width of ${MODE}`)).toHaveValue("third");
  await expect(page.getByLabel(`Width of ${SUMMARY}`)).toHaveValue("half");
  await expect(page.getByLabel(`Width of ${SUMMARY}`).locator("option")).toHaveText(["Half", "Two thirds", "Full width"]);
  await expect(page.getByLabel(`Width of ${MODE}`).locator("option")).toHaveText(["One third", "Half", "Two thirds", "Full width"]);

  await page.getByRole("button", { name: "Save and view" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(first);
  // Two of six columns for the third; the half, last, fills the rest of the row.
  const cells = page.locator("[data-look] > div");
  await expect(cells).toHaveCount(2);
  await expect(cells.nth(0)).toHaveClass(/lg:col-span-2/);
  await expect(cells.nth(1)).toHaveClass(/lg:col-span-4/);
  const mode = await cells.nth(0).boundingBox();
  const grid = await page.locator("[data-look]").boundingBox();
  expect(mode!.width).toBeLessThan(grid!.width / 2.5);
  // The summary's tiles wrap within its width rather than spilling out of it.
  const summary = await cells.nth(1).boundingBox();
  const tiles = await cells.nth(1).getByRole("link").evaluateAll((links) => links.map((l) => l.getBoundingClientRect().right));
  expect(Math.max(...tiles)).toBeLessThanOrEqual(summary!.x + summary!.width + 1);

  // Moved to the second dashboard, with its width.
  await page.goto(firstUrl);
  await page.getByLabel(`Dashboard to move ${MODE} to`).selectOption({ label: second });
  await page.getByRole("button", { name: `Move ${MODE} to the chosen dashboard` }).click();
  await expect(page.getByRole("status")).toContainText("the widget moved");
  await expect(page.getByRole("button", { name: `Remove ${MODE}` })).toHaveCount(0);
  await page.getByRole("status").getByRole("link", { name: `Open ${second}` }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(second);
  await expect(page.locator("[data-look] > div")).toHaveCount(1);
  // Alone on the dashboard, it fills the row; its own width is kept in the editor.
  await expect(page.getByRole("img", { name: MODE }).or(page.getByRole("list", { name: MODE }))).toBeVisible();
  await page.getByRole("link", { name: "Edit dashboard" }).click();
  await expect(page.getByLabel(`Width of ${MODE}`)).toHaveValue("third");
});
