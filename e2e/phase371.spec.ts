// Phase 371: the Helpdesk dashboard's numbers open the requests they count, with the dashboard's
// site kept, whatever Time Filter the person keeps on the request list (Last 24 hours here, which
// would hide all three requests of the run). Each list shows the filter it was opened with.
// Phase 377: each number opens its requests in a pop-up first, and "Go to list" opens the list.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p371", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

/** The run's requests the list shows, by their last word (once the request list is on screen). */
async function shown(page: Page, name: string) {
  await expect(page).toHaveURL(/\/requests\?/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const subjects = await page.getByRole("link", { name: new RegExp(`^${name} `) }).allTextContents();
  return [...new Set(subjects.map((s) => s.trim().split(" ").pop()))].sort();
}

/** Phase 377: a number opens its requests in a pop-up first; "Go to list" opens the list. */
async function openList(page: Page, link: ReturnType<Page["getByRole"]>) {
  await link.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("link", { name: "Go to list" }).click();
}

test("Helpdesk numbers open their lists with the site kept", async ({ page }) => {
  test.setTimeout(180_000);
  const out = task("on", Date.now().toString(36));
  const run = JSON.parse(out.slice(out.indexOf("P371 ") + 5).trim().split("\n")[0]) as { site: string; name: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const home = `/dashboard?site=${run.site}`;

  // A counter: Unassigned.
  await page.goto(home);
  await openList(page, page.getByRole("link", { name: /^1 Unassigned$/ }));
  await expect(page).toHaveURL(new RegExp(`/requests\\?view=unassigned&site=${run.site}&range=all$`));
  expect(await shown(page, run.name)).toEqual(["soon"]);

  // A bar: the priority not set, two open requests of the site.
  await page.goto(home);
  await openList(page, page.getByRole("list", { name: "Open requests by priority" }).getByRole("link", { name: "Not set" }));
  await expect(page).toHaveURL(/priority=none/);
  expect(await shown(page, run.name)).toEqual(["later", "soon"]);

  // A column: due within 60 minutes; the list says so and can drop it.
  await page.goto(home);
  await openList(page, page.getByRole("link", { name: "1 open request due in 0–60 minutes" }));
  await expect(page).toHaveURL(/approaching=60/);
  await expect(page.getByRole("link", { name: "Clear the approaching target filter" })).toHaveText("Due within 60 minutes ×");
  expect(await shown(page, run.name)).toEqual(["soon"]);
  await page.getByRole("link", { name: "Clear the approaching target filter" }).click();
  await expect(page).not.toHaveURL(/approaching=/);
  expect(await shown(page, run.name)).toEqual(["later", "soon"]);

  // A point on the trend: completed yesterday.
  await page.goto(home);
  const yesterday = await page.evaluate(() => {
    const d = new Date(Date.now() - 86_400_000);
    return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" }).replace(",", "");
  });
  await openList(page, page.getByRole("link", { name: `${yesterday}: 1 completed` }));
  await expect(page).toHaveURL(/view=completed&completed=\d{4}-\d{2}-\d{2}/);
  await expect(page.getByRole("link", { name: "Clear the completed day filter" })).toBeVisible();
  expect(await shown(page, run.name)).toEqual(["done"]);

  // The site rides along in the list's own filter.
  await expect(page.locator('select[name="site"]')).toHaveValue(run.site);
});
