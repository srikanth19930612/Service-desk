// Phase 384: the Helpdesk analytics: incoming requests with a forecast, the heatmap of when
// requests miss their target (and its switch to requests raised), each technician's workload
// against the team's average, and the open backlog by age. Each number opens what it counts.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p384", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

/** Opens a number's pop-up, goes to its list and returns the run's request names shown there. */
async function namesListed(page: Page, prefix: string) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL(/\/requests\?/);
  const subjects = await page.getByRole("link", { name: new RegExp(`^${prefix} `) }).allTextContents();
  return [...new Set(subjects.map((s) => s.trim().split(" ").pop()))].sort();
}

test("the analytics count the dashboard's requests and open exactly them", async ({ page }) => {
  test.setTimeout(180_000);
  const out = task("on", Date.now().toString(36));
  const run = JSON.parse(out.slice(out.indexOf("P384 ") + 5).trim().split("\n")[0]) as { site: string; name: string; tech: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const home = `/dashboard?site=${run.site}`;
  await page.goto(home);

  // Incoming requests: today's one so far, then the forecast, named on the widget.
  await expect(page.getByRole("img", { name: /today so far \(1\), and the forecast for the next 7 days/ })).toBeVisible();
  await expect(page.getByText("Expected: the average of the same weekday over the last 4 weeks")).toBeVisible();

  // The workload: the technician carries 3 of the 4 open requests, 1.5 times the average of 2.
  await expect(page.getByText("On average 2 open requests per technician")).toBeVisible();
  await expect(page.getByText("1.5× average")).toBeVisible();
  await page.getByRole("link", { name: `${run.tech}: 3 open, 1 overdue, oldest 20 days`, exact: true }).click();
  expect(await namesListed(page, run.name)).toEqual(["four", "today", "twenty"]);

  // The backlog by age: one request in each of four buckets; 3–6 days opens the one raised 4 days ago.
  await page.goto(home);
  const ages = page.getByRole("list", { name: "Open requests by how long ago they were raised" });
  for (const [name, n] of [
    ["Open, raised today: 1", 1],
    ["Open, raised 1–2 days ago: 0", 1],
    ["Open, raised 3–6 days ago: 1", 1],
    ["Open, raised 2–4 weeks ago: 1", 1],
    ["Open, raised 4 weeks ago or more: 1", 1],
  ] as const) {
    await expect(ages.getByRole("link", { name, exact: true })).toHaveCount(n);
  }
  await ages.getByRole("link", { name: "Open, raised 3–6 days ago: 1" }).click();
  expect(await namesListed(page, run.name)).toEqual(["four"]);

  // The heatmap: missed targets by default; its menu switches to requests raised and back.
  await page.goto(home);
  await expect(page.getByRole("img", { name: "When requests miss their target (30 days), by weekday and hour." })).toBeVisible();
  await page.getByLabel("When requests miss their target (30 days) menu").click();
  await page.getByRole("link", { name: "Requests raised" }).click();
  await expect(page).toHaveURL(/heat=raised/);
  await expect(page.getByRole("img", { name: "When requests come in (30 days), by weekday and hour." })).toBeVisible();
  await expect(page.getByText("Busiest:", { exact: false })).toBeVisible();
});
