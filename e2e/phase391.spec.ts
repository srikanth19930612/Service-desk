// Phase 391: arranging a custom dashboard on Home. The administrator's dashboard has a note and
// two widgets; in arrange mode on Home the note is moved last by keyboard, a widget made one third
// wide by its width choice and the other removed and added back. Cancel keeps nothing; Save
// layout keeps it all, and the editor lists the new order with the note's text intact.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p391", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const MODE = "Open requests by mode";
const OVERDUE = "Overdue";
const NOTE = "P391 note";

const arranger = (page: Page) => page.getByRole("form", { name: /^Arrange E2E P391/ });
/** The widgets in arrange mode, in order, by name. */
const order = (page: Page) => arranger(page).locator("[data-widget] > div:first-child > span:first-of-type").allTextContents();

async function add(page: Page, label: string) {
  const adding = page.getByRole("group", { name: "Add a widget" });
  await adding.getByLabel("Widget").selectOption({ label });
  await page.getByRole("button", { name: "Add widget" }).click();
  await expect(page.getByRole("button", { name: `Remove ${label}` })).toBeVisible();
}

test("the owner arranges a custom dashboard on Home, and it is kept", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const name = `E2E P391 ${Date.now().toString(36)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard/custom/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create dashboard" }).click();
  await expect(page.getByRole("status")).toContainText("Dashboard created");
  const editor = page.url();
  // A note first, then two widgets.
  const note = page.getByRole("group", { name: "Add a note" });
  await note.getByLabel("Note title").fill(NOTE);
  await note.getByLabel("Note text").fill("Kept as written.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByRole("button", { name: `Remove ${NOTE}` })).toBeVisible();
  await add(page, MODE);
  await add(page, OVERDUE);
  await page.getByRole("button", { name: "Save and view" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);

  // Arrange widgets, from the dashboard's own button.
  await page.getByRole("link", { name: "Arrange widgets" }).click();
  await expect(arranger(page)).toBeVisible();
  await expect(arranger(page)).toHaveAttribute("data-ready", "true");
  expect(await order(page)).toEqual([NOTE, MODE, OVERDUE]);
  // The note goes last by keyboard; the focus stays on its handle.
  await arranger(page).getByRole("button", { name: `Move ${NOTE}`, exact: true }).focus();
  await page.keyboard.press("End");
  expect(await order(page)).toEqual([MODE, OVERDUE, NOTE]);
  await expect(arranger(page).getByRole("button", { name: `Move ${NOTE}`, exact: true })).toBeFocused();
  // One third for the first; the second removed, then added back at the end.
  await arranger(page).getByRole("combobox", { name: `Width of ${MODE}` }).selectOption("third");
  await arranger(page).getByRole("button", { name: `Remove ${OVERDUE}` }).click();
  expect(await order(page)).toEqual([MODE, NOTE]);
  await arranger(page).getByLabel("Add a widget").selectOption({ label: OVERDUE });
  await arranger(page).getByRole("button", { name: "Add", exact: true }).click();
  expect(await order(page)).toEqual([MODE, NOTE, OVERDUE]);

  // Cancel keeps nothing.
  await arranger(page).getByRole("link", { name: "Cancel" }).click();
  await expect(arranger(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Arrange widgets" }).click();
  await expect(arranger(page)).toHaveAttribute("data-ready", "true");
  expect(await order(page)).toEqual([NOTE, MODE, OVERDUE]);
  await expect(arranger(page).getByRole("combobox", { name: `Width of ${MODE}` })).toHaveValue("half");

  // Again, and saved.
  await arranger(page).getByRole("button", { name: `Move ${NOTE}`, exact: true }).focus();
  await page.keyboard.press("End");
  await arranger(page).getByRole("combobox", { name: `Width of ${MODE}` }).selectOption("third");
  await arranger(page).getByRole("button", { name: "Save layout" }).click();
  await expect(arranger(page)).toHaveCount(0);
  await expect(page).toHaveURL(/dashboard=d%3A/);
  const cells = page.locator("[data-look] > div");
  await expect(cells).toHaveCount(3);
  await expect(cells.nth(0)).toHaveClass(/lg:col-span-2/);
  await expect(cells.nth(2)).toContainText("Kept as written.");

  // The editor shows the same order and width, the note's text as written.
  await page.goto(editor);
  await expect(page.getByLabel(`Width of ${MODE}`)).toHaveValue("third");
  const rows = page.getByRole("button", { name: /^Remove / });
  expect(await rows.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).toEqual([`Remove ${MODE}`, `Remove ${OVERDUE}`, `Remove ${NOTE}`]);
  await expect(page.getByLabel(`Text of ${NOTE}`)).toHaveValue("Kept as written.");
});
