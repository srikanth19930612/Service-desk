// Phase 437: Home opens its numbers, tasks, reminders and announcements in place; the Activities
// dashboard works on requests and tasks without leaving it; a chart counts by another property; a
// widget is enlarged and put back.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const admin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const panel = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Two unassigned requests, two tasks of the administrator (one overdue) and an activity; all named after the tag. */
function make(): { tag: string; first: string; second: string } {
  const tag = `E2E P437 ${Date.now().toString(36)}`;
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p437", tag.split(" ")[2]], { stdio: "pipe", shell: true });
  return { tag, first: `${tag} first`, second: `${tag} second` };
}

test("Home opens a number's requests, and one of them beside the list", async ({ page }) => {
  test.setTimeout(120_000);
  const made = make();
  await admin(page);
  await page.goto("/");
  await page.getByRole("region", { name: "My requests", exact: true }).getByRole("link", { name: /My overdue requests/ }).click();
  const list = page.locator("dialog[open]");
  await expect(list.getByRole("link", { name: "Go to list" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  const row = list.getByRole("row").filter({ hasText: `${made.tag} mine` });
  await row.getByRole("link").click();
  const record = panel(page, `${made.tag} mine`);
  await expect(record.getByTestId("request-preview")).toBeVisible();
  await expect(row).toHaveAttribute("data-peeking", "");
  // Escape takes the record away first, then the list.
  await page.keyboard.press("Escape");
  await expect(record).toHaveCount(0);
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
});

test("Home opens a task, a reminder and an announcement at the side", async ({ page }) => {
  test.setTimeout(180_000);
  const { tag } = make();
  await admin(page);
  await page.goto("/");
  const tasks = page.getByRole("region", { name: "My tasks", exact: true });
  const task = tasks.getByRole("link", { name: `${tag} late task` });
  await task.click();
  const record = panel(page, `${tag} late task`);
  await expect(record.getByRole("definition").filter({ hasText: "Open" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  // Closed there: the panel and the list behind it both follow.
  page.once("dialog", (d) => d.accept());
  await record.getByRole("button", { name: "Close task" }).click();
  await expect(record.getByRole("definition").filter({ hasText: "Completed" })).toBeVisible();
  await expect(record.getByRole("button", { name: "Close task" })).toHaveCount(0);
  await expect(task).toHaveCount(0);
  await record.getByRole("button", { name: "Close", exact: true }).click();
  await expect(record).toHaveCount(0);

  // The reminder is reworded.
  const reminders = page.getByRole("region", { name: "My reminders", exact: true });
  await reminders.getByRole("link", { name: `${tag} reminder` }).click();
  const note = panel(page, `${tag} reminder`);
  await note.getByLabel("Summary").fill(`${tag} reworded`);
  await note.getByRole("button", { name: "Save" }).click();
  await expect(reminders.getByRole("link", { name: `${tag} reworded` })).toBeVisible();
  await panel(page, `${tag} reworded`).getByRole("button", { name: "Close", exact: true }).click();

  // An announcement, followed from the panel; its link still opens the full page in a new tab.
  const news = page.getByRole("region", { name: "Latest announcements", exact: true }).getByRole("link", { name: `${tag} news` });
  await news.click();
  const read = panel(page, `${tag} news`);
  await expect(read).toContainText("For the desk.");
  await read.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(read.getByRole("button", { name: /^Following/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(read).toHaveCount(0);
  await expect(news).toBeFocused();
  const [tab] = await Promise.all([page.context().waitForEvent("page"), news.click({ modifiers: ["ControlOrMeta"] })]);
  await expect(tab).toHaveURL(/\/announcements\/\w+$/);
});

test("the Activities dashboard picks up, assigns and closes requests in place", async ({ page }) => {
  test.setTimeout(180_000);
  const made = make();
  await admin(page);
  await page.goto("/dashboard?dashboard=activities");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Activities dashboard");
  const tile = page.getByRole("group", { name: "Requests at a glance" }).getByRole("link", { name: /Unassigned$/ });
  const before = Number((await tile.innerText()).match(/\d+/)![0]);
  const work = page.locator("[data-widget-card]").filter({ has: page.getByRole("heading", { name: "Requests to work on" }) });
  await work.getByRole("button", { name: "Unassigned", exact: true }).click();
  const row = (name: string) => work.getByRole("row").filter({ hasText: name });
  await expect(row(made.first)).toBeVisible();
  await expect(work.getByRole("button", { name: "Pick up" })).toBeDisabled();
  await row(made.first).getByRole("checkbox").check();
  await row(made.second).getByRole("checkbox").check();
  await expect(work.getByText("2 ticked")).toBeVisible();
  await work.getByRole("button", { name: "Pick up" }).click();
  await expect(work.getByText("2 request(s) updated.")).toBeVisible();
  await expect(row(made.first)).toHaveCount(0);
  await expect(tile).toHaveText(new RegExp(`^${before - 2}\\s*Unassigned$`));

  // A row opens its request at the side.
  await work.getByRole("button", { name: "Due today", exact: true }).click();
  await row(made.first).getByRole("link").click();
  await expect(panel(page, made.first).getByTestId("request-preview")).toContainText("E2E Admin");
  await page.keyboard.press("Escape");

  // Closed with a resolution and a comment (a request without a resolution stays open and says so); an unticked one stays.
  await row(made.first).getByRole("checkbox").check();
  await work.getByRole("button", { name: "Close", exact: true }).click();
  await work.getByRole("button", { name: "Close 1" }).click();
  await expect(work.getByText(/Add a resolution before resolving or closing/)).toBeVisible();
  await work.getByLabel(/^Resolution/).fill("Restarted the printer service.");
  await work.getByLabel("Closure comments").fill("Done on the dashboard.");
  await work.getByRole("button", { name: "Close 1" }).click();
  await expect(work.getByText("1 request(s) updated.")).toBeVisible();
  await expect(row(made.first)).toHaveCount(0);
  await expect(row(made.second)).toBeVisible();
});

test("the Activities dashboard closes ticked tasks", async ({ page }) => {
  test.setTimeout(120_000);
  const { tag } = make();
  await admin(page);
  await page.goto("/dashboard?dashboard=activities");
  const work = page.locator("[data-widget-card]").filter({ has: page.getByRole("heading", { name: "Tasks to work on" }) });
  await work.getByRole("button", { name: /^Overdue/ }).click();
  await expect(work.getByRole("listitem").filter({ hasText: `${tag} late task` })).toContainText("overdue");
  await work.getByRole("checkbox", { name: `Tick ${tag} late task` }).check();
  await work.getByRole("button", { name: "Close the ticked tasks" }).click();
  await expect(work.getByText("1 task closed.")).toBeVisible();
  await expect(work.getByRole("listitem").filter({ hasText: `${tag} late task` })).toHaveCount(0);
});

test("a chart counts by another property, and the choice stays with the filters", async ({ page }) => {
  await admin(page);
  await page.goto("/dashboard");
  const card = page.locator("[data-widget-card]").filter({ has: page.getByRole("heading", { name: "Open requests by technician" }) });
  await card.locator("summary").click();
  await card.getByRole("link", { name: "Open requests by priority" }).click();
  await expect(page).toHaveURL(/[?&]counts=priority/);
  await expect(page.getByRole("columnheader", { name: "Priority", exact: true })).toBeVisible();
  // Choosing a group keeps it; the standard choice leaves the address.
  await page.getByLabel("Group", { exact: true }).selectOption("none");
  await expect(page).toHaveURL((u) => u.searchParams.get("counts") === "priority" && u.searchParams.get("group") === "none");
  const now = page.locator("[data-widget-card]").filter({ has: page.getByRole("columnheader", { name: "Priority", exact: true }) });
  await now.locator("summary").click();
  await now.getByRole("link", { name: "Open requests by technician" }).click();
  await expect(page).toHaveURL((u) => !u.searchParams.has("counts") && u.searchParams.get("group") === "none");
});

test("a widget is enlarged to the window and put back", async ({ page }) => {
  await admin(page);
  await page.goto("/dashboard");
  const card = page.locator("[data-widget-card]").filter({ has: page.getByRole("heading", { name: "Open requests by technician" }) });
  const small = (await card.boundingBox())!;
  const button = card.getByRole("button", { name: "Enlarge: Open requests by technician" });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const large = (await card.boundingBox())!;
  expect(large.width).toBeGreaterThan(small.width * 1.3);
  // As high as its content, in the middle of the window and never past its edges.
  const window = page.viewportSize()!;
  expect(large.y).toBeGreaterThanOrEqual(0);
  expect(large.y + large.height).toBeLessThanOrEqual(window.height);
  expect(Math.abs(large.y + large.height / 2 - window.height / 2)).toBeLessThan(20);
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const back = (await card.boundingBox())!;
  expect(Math.round(back.width)).toBe(Math.round(small.width));

  // A long one scrolls inside the window, to its last row.
  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto("/dashboard?dashboard=activities");
  const long = page.locator("[data-widget-card]").filter({ has: page.getByRole("heading", { name: "Requests to work on" }) });
  await long.getByRole("button", { name: /^Enlarge/ }).click();
  const last = long.getByRole("row").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 0.95 });
  const [sheet, end] = [(await long.boundingBox())!, (await last.boundingBox())!];
  expect(end.y + end.height).toBeLessThanOrEqual(sheet.y + sheet.height + 1);
});

test("Home and the Activities dashboard fit a phone, a tablet and a laptop", async ({ page }) => {
  test.setTimeout(120_000);
  make();
  await admin(page);
  for (const width of [375, 820, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/", "/dashboard?dashboard=activities"]) {
      await page.goto(path);
      expect(await sideways(page), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
    await page.goto("/");
    await page.getByRole("region", { name: "My tasks", exact: true }).getByRole("listitem").first().getByRole("link").click();
    await expect(page.getByRole("dialog").getByRole("heading", { level: 2 })).toBeVisible();
    expect(await sideways(page), `the panel at ${width}`).toBeLessThanOrEqual(0);
  }
});
