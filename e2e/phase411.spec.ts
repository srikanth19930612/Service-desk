// Phase 411: a project task due on a day is on time until that day is over for the person looking,
// and is never shown with a clock time: on the dashboard, in the activities queue, in the scheduler,
// on the resources page and on the project's own tables, read in India and in New York
// (global setup removes the "E2E " projects).
import { DateTime } from "luxon";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const DESK = process.env.APP_TIME_ZONE || "Asia/Kolkata";
const CLOCK = /\d{1,2}:\d{2}/;
const MILESTONE = "E2E P411 Milestone";
const RED = /text-red-700/;

async function addTask(page: Page, title: string, day: string) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Milestone").selectOption({ label: MILESTONE });
  await form.getByLabel("Due").fill(day);
  await form.getByText("More details").click();
  await form.getByLabel("Starts").fill(day);
  await form.getByLabel("Owner").selectOption({ label: "E2E Admin" });
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
}

/** The person's own time zone, on My account; "" is the desk's. */
async function readIn(page: Page, zone: string) {
  await page.goto("/account");
  const select = page.getByLabel("My time zone");
  await select.selectOption(zone);
  await select.locator("xpath=ancestor::form").getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible({ timeout: 15_000 });
}

test("a project task is on time through its due day, and has no clock time, in India and in New York", async ({ page }) => {
  test.setTimeout(420_000);
  const tag = Date.now().toString(36).slice(-5);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P411 ${tag}`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P411 ${tag}`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByLabel("Milestone", { exact: true }).fill(MILESTONE);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: MILESTONE })).toBeVisible();
  const milestoneUrl = new URL((await page.getByRole("link", { name: MILESTONE }).getAttribute("href"))!, page.url()).href.split("?")[0];
  const days: string[] = [];

  page.on("dialog", (d) => d.accept());
  await page.goto("/dashboard/customise");
  await page.getByRole("checkbox", { name: /^My open tasks/ }).check();
  await page.getByRole("button", { name: "Save dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

  try {
    for (const [name, zone] of [["India", ""], ["New York", "America/New_York"]]) {
      await readIn(page, zone);
      const today = DateTime.now().setZone(zone || DESK);
      const tasks = [
        { title: `E2E P411 ${name} due today ${tag}`, on: today, late: false },
        { title: `E2E P411 ${name} due yesterday ${tag}`, on: today.minus({ days: 1 }), late: true },
      ];
      await page.goto(`${projectUrl}?tab=tasks`);
      for (const t of tasks) await addTask(page, t.title, t.on.toISODate()!);

      days.push(...tasks.map((t) => t.on.toISODate()!));

      // The project's tasks: the day, red once it is over.
      for (const t of tasks) {
        const card = page.locator("summary").filter({ has: page.getByRole("link", { name: t.title, exact: true }) });
        const due = card.getByText(t.on.toFormat("d LLL yyyy"), { exact: true }).last();
        await expect(due).toBeVisible();
        if (t.late) await expect(due).toHaveClass(RED);
        else await expect(due).not.toHaveClass(RED);
      }

      // The same on the project's plan and on the milestone's own tasks.
      for (const url of [`${projectUrl}?tab=plan`, `${milestoneUrl}?tab=tasks`]) {
        await page.goto(url);
        for (const t of tasks) {
          const row = page.getByRole("row").filter({ hasText: t.title });
          const due = row.getByText(t.on.toFormat("d LLL yyyy"), { exact: true }).last();
          await expect(due).toBeVisible();
          if (t.late) await expect(due).toHaveClass(RED);
          else await expect(due).not.toHaveClass(RED);
        }
      }

      // The dashboard's open tasks.
      await page.goto("/dashboard");
      for (const t of tasks) {
        const item = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: t.title, exact: true }) });
        const due = item.getByText(t.on.toFormat("d LLL yyyy"), { exact: true });
        await expect(due).toBeVisible({ timeout: 30_000 });
        if (t.late) await expect(due).toHaveClass(RED);
        else await expect(due).not.toHaveClass(RED);
      }

      // The activities queue: the mark with its weekday alone, and both date columns.
      await page.goto("/activities?mode=list&showing=tasks");
      const columns = page.locator('details[data-menu="columns"]');
      await openDetails(columns);
      await columns.getByRole("checkbox", { name: "Scheduled Start Time" }).check();
      await columns.getByRole("checkbox", { name: "Scheduled End Time" }).check();
      await columns.getByRole("button", { name: "Show columns" }).click();
      for (const t of tasks) {
        const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: t.title }) });
        const day = t.on.toFormat("d LLL yyyy");
        await expect(row).toContainText(new RegExp(`Scheduled Start Time ?: ?${day}(?!,)`), { timeout: 15_000 });
        await expect(row).toContainText(new RegExp(`Scheduled End Time ?: ?${day}(?!,)`));
        const mark = row.getByRole("cell").last();
        await expect(mark).toContainText(`Due ${day}, ${t.on.toFormat("ccc")}${t.late ? " (overdue)" : ""}`);
        await expect(mark).not.toContainText(CLOCK);
        if (!t.late) await expect(mark).not.toContainText("overdue");
      }
      await page.goto("/activities?mode=board&showing=tasks&density=comfort");
      for (const t of tasks) {
        // The card: its creation is a moment, its due day is not.
        const card = page.locator("[draggable]").filter({ has: page.getByRole("link", { name: t.title }) });
        await card.scrollIntoViewIfNeeded();
        await expect(card).toContainText(new RegExp(`Due ${t.on.toFormat("d LLL yyyy")}(?!,)`));
      }

      // The scheduler, whose days are the desk's: under its own day, without a time.
      await page.goto("/scheduler");
      for (const t of tasks) {
        // Yesterday is last week's on the first day of a week.
        const heading = page.getByRole("heading", { name: t.on.toFormat("cccc d LLL"), exact: true });
        if (!(await heading.count())) continue;
        const day = heading.locator("xpath=..");
        const entry = day.getByRole("listitem").filter({ has: page.getByRole("link", { name: t.title, exact: true }) });
        await expect(entry).toContainText("Task due");
        await expect(entry).not.toContainText(CLOCK);
      }

      // Who carries the project's work: only tasks whose day is over count as overdue.
      await page.goto(`${projectUrl}?tab=resources`);
      const load = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Overdue tasks" }) });
      await expect(load.getByRole("row").filter({ hasText: "E2E Admin" }).getByRole("cell").nth(3)).toHaveText(String(days.filter((d) => d < today.toISODate()!).length));
    }
  } finally {
    // As it was, for the specs after this one: the zone, the queue's details and the dashboard.
    await readIn(page, "");
    await page.goto("/activities?mode=list&showing=tasks");
    const columns = page.locator('details[data-menu="columns"]');
    await openDetails(columns);
    await columns.getByRole("button", { name: "Reset" }).click();
    await expect(columns.getByRole("checkbox", { name: "Scheduled End Time" })).not.toBeChecked({ timeout: 15_000 });
    await expect(page.getByText("Scheduled End Time :")).toHaveCount(0);
    await page.goto("/dashboard/customise");
    await page.getByRole("button", { name: "Back to the standard layout" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  }
});
