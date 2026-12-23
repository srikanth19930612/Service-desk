// Phase 410: the project pages. A project task shows its scheduled days without a clock time, on
// its own page and on the resource timeline; the project's header shows the % completed entered; a
// copy keeps the dependencies; a milestone's actual dates read as its scheduled ones do; the
// linked changes fit beside the side panel; names stay inside the diagram's boxes; and the
// milestone picker fits a phone (global setup removes the "E2E " projects).
import { DateTime } from "luxon";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const today = DateTime.now().setZone(process.env.APP_TIME_ZONE || "Asia/Kolkata");
const typed = (days: number) => today.plus({ days }).toISODate()!;
const shown = (days: number) => today.plus({ days }).toFormat("d LLL yyyy");
const MILESTONE = "E2E P410 Core switches, cabling and wireless access points on every floor";

async function addTask(page: Page, title: string, starts: number, due: number) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill(typed(due));
  await form.getByText("More details").click();
  await form.getByLabel("Starts").fill(typed(starts));
  await form.getByLabel("Owner").selectOption({ label: "E2E Admin" });
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
}

test("the project pages show days as days, the typed progress, and everything within reach", async ({ page }) => {
  test.setTimeout(300_000);
  const run = Date.now().toString(36).slice(-5);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P410 ${run} WWWWWW WWWWWW WWWWWW`);
  await page.getByLabel("% completed").fill("60");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P410 ${run}`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  // The figure entered, though no task is done.
  await expect(page.getByText("60% done", { exact: true })).toBeVisible();

  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByLabel("Milestone", { exact: true }).fill(MILESTONE);
  await page.getByLabel("Due", { exact: true }).fill(typed(6));
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: MILESTONE })).toBeVisible();
  await page.goto(`${projectUrl}?tab=tasks`);
  await addTask(page, "E2E P410 Order the racks and the patch panels", 0, 2);
  await addTask(page, "E2E P410 Fit the racks", 1, 1);
  await expect(page.getByText("60% done", { exact: true })).toBeVisible();

  // On a phone the milestone picker's button is on the screen.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  const show = page.getByRole("button", { name: "Show", exact: true });
  await expect(show).toBeVisible();
  // Without scrolling the page sideways to it: nothing on the page is wider than the screen.
  const reach = await show.evaluate((b) => ({ right: b.getBoundingClientRect().right + scrollX, card: b.closest("form")!.parentElement!.getBoundingClientRect().right + scrollX, page: document.documentElement.scrollWidth }));
  expect(reach.page).toBeLessThanOrEqual(375);
  expect(reach.right).toBeLessThanOrEqual(reach.card + 1);
  await page.getByLabel("Tasks of").selectOption({ label: MILESTONE });
  await show.click();
  await expect(page).toHaveURL(/view=m%3A/);
  await page.setViewportSize({ width: 1440, height: 900 });

  // The task page: the days, and no time of day.
  await page.goto(`${projectUrl}?tab=tasks`);
  await page.getByRole("link", { name: "E2E P410 Fit the racks", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P410 Fit the racks/ })).toBeVisible({ timeout: 30_000 });
  const main = page.getByRole("main");
  await expect(main).toContainText(`Scheduled start${shown(1)}Scheduled end${shown(1)}Actual start`);
  await page.goto(`${page.url().split("?")[0]}?tab=dependency`);
  await page.getByLabel("Preceding task").selectOption({ label: "E2E P410 Order the racks and the patch panels" });
  await page.getByRole("button", { name: "Add preceding task" }).click();
  await expect(page.getByRole("link", { name: "E2E P410 Order the racks and the patch panels" })).toBeVisible({ timeout: 15_000 });

  // The resource timeline: the days again; a task of one day is placed.
  await page.goto(`${projectUrl}?tab=resources&zoom=days&unscheduled=1`);
  const timeline = page.getByRole("group", { name: "Resource timeline" });
  await expect(timeline.getByRole("link", { name: `E2E P410 Order the racks and the patch panels, ${shown(0)} – ${shown(2)}` })).toBeVisible();
  await expect(timeline.getByRole("link", { name: `E2E P410 Fit the racks, ${shown(1)}`, exact: false })).toBeVisible();
  await expect(timeline.getByText("Unscheduled:")).toHaveCount(0);

  // The diagram: each name is drawn inside its box, wide letters too.
  await page.goto(`${projectUrl}/dependencies`);
  const nodes = page.locator("svg g[data-node]");
  await expect(nodes).toHaveCount(4);
  const over = await nodes.evaluateAll((all) =>
    all.filter((g) => {
      const box = g.querySelector("rect")!;
      // The name's own drawing area cuts it off; its bounding box would count the part cut off too.
      const area = g.querySelector("svg")!;
      const right = (e: SVGRectElement | SVGSVGElement) => e.x.baseVal.value + e.width.baseVal.value;
      return right(area) > right(box) || !/hidden|clip/.test(getComputedStyle(area).overflow);
    }).length,
  );
  expect(over).toBe(0);

  // A copy keeps the dependency.
  await page.goto(`${projectUrl}/copy`);
  await page.getByLabel("Title", { exact: true }).fill(`E2E P410 ${run} Copy`);
  await page.getByRole("button", { name: "Copy project", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P410 ${run} Copy`) })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${page.url().split("?")[0]}/dependencies`);
  await expect(page.getByRole("list", { name: "Task dependencies" })).toContainText("E2E P410 Fit the racks waits on E2E P410 Order the racks and the patch panels");

  // The milestone page once closed: its actual end reads like the scheduled one.
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByRole("link", { name: MILESTONE }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(MILESTONE) })).toBeVisible({ timeout: 30_000 });
  // The day it is closed, read from the clock now: a run that began before midnight may end after it.
  const closedOn = DateTime.now().setZone(today.zone).toFormat("d LLL yyyy");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(main).toContainText(`Schedule end${shown(6)}`);
  await expect(main).toContainText(`Actual end${closedOn}`, { timeout: 15_000 });

  // A linked change with a long title: Unlink is on the screen beside the side panel.
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P410 Replace the core switches in the head office server room over the weekend");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P410 Replace the core switches/ })).toBeVisible({ timeout: 30_000 });
  const change = page.url().split("?")[0].split("/").pop()!;
  await page.goto(`${projectUrl}?tab=associations`);
  await page.getByLabel("Change number").fill(change);
  await page.getByRole("button", { name: "Link change" }).click();
  const row = page.getByRole("row").filter({ hasText: "E2E P410 Replace the core switches" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  const fits = await row.evaluate((tr) => {
    const table = tr.closest("table")!;
    const cut = table.parentElement!.getBoundingClientRect().right;
    return tr.querySelector("button")!.getBoundingClientRect().right <= cut + 1 && table.parentElement!.scrollWidth <= table.parentElement!.clientWidth + 1;
  });
  expect(fits).toBe(true);
});
