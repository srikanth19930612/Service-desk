// Phase 406: the Helpdesk dashboard's open requests by category and request inflow, the parts a
// donut folds into "Other", and the Home tabs on Tasks. The run has a site of its own with ten
// categories and fourteen open requests (e2e/p406-tasks.ts), so every number here is the run's:
// category 0 has three requests, category 1 two, the others and "Not set" one each; one request
// was raised 2 hours ago, one 26 hours ago, one 3 days ago and one 20 days ago, the rest earlier.
// Each number opens its requests in a pop-up first (Phase 377); "Go to list" opens the list.
import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { holdStill, signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p406-tasks.ts", ...args], { encoding: "utf8", shell: true });

type Run = { site: string; name: string };
let run: Run;

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  const out = task("on", Date.now().toString(36));
  run = JSON.parse(out.slice(out.indexOf("P406 ") + 5).trim().split("\n")[0]) as Run;
});
test.afterAll(() => {
  task("off");
});

const home = () => `/dashboard?site=${run.site}`;

/** A number opens its requests in a pop-up first; "Go to list" opens the list. */
async function openList(page: Page, link: Locator) {
  await link.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL(/\/requests\?/);
}

/** The run's requests the list shows, by the last word of their subject (once the request list is on screen). */
async function shown(page: Page) {
  await expect(page).toHaveURL(/\/requests\?/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const subjects = await page.getByRole("link", { name: new RegExp(`^${run.name} req `) }).allTextContents();
  return [...new Set(subjects.map((s) => s.trim().split(" ").pop()))].sort();
}

/** The list shows exactly these requests of the run (waited for: the list is drawn after its address changes). */
async function expectShown(page: Page, names: string[]) {
  await expect.poll(() => shown(page), { timeout: 20_000 }).toEqual(names);
}

/** The list's site filter and "All" time, as the dashboard's links pin them. */
async function expectSiteAndAllTime(page: Page) {
  await expect(page).toHaveURL(new RegExp(`site=${run.site}`));
  await expect(page).toHaveURL(/range=all/);
}

test("E2E open requests by category: the largest parts first, each opening its requests", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await holdStill(page);
  await page.goto(home());
  await expect(page.getByRole("heading", { level: 2, name: "Open requests by category" })).toBeVisible();
  const donut = page.getByRole("img", { name: "Open requests by category" });
  // Fourteen open requests at the site.
  await expect(donut.locator("text")).toHaveText("14");
  // The legend: the largest first, then the rest by name, and one entry for what is folded.
  const legend = page.locator("ul").filter({ has: page.getByRole("link", { name: `${run.name} cat 0`, exact: true }) }).last();
  await expect(legend.getByRole("listitem")).toHaveText([
    new RegExp(`^${run.name} cat 0\\s*3$`),
    new RegExp(`^${run.name} cat 1\\s*2$`),
    new RegExp(`^${run.name} cat 2\\s*1$`),
    new RegExp(`^${run.name} cat 3\\s*1$`),
    new RegExp(`^${run.name} cat 4\\s*1$`),
    new RegExp(`^${run.name} cat 5\\s*1$`),
    new RegExp(`^${run.name} cat 6\\s*1$`),
    /^Other\s*4$/,
  ]);
  // A slice is a link named with its count, for a person who does not see the chart.
  await expect(donut.locator(`a[aria-label="${run.name} cat 0: 3"]`)).toBeAttached();

  // Category 0 opens its three requests, with the site kept and All time pinned.
  await openList(page, legend.getByRole("link", { name: `${run.name} cat 0`, exact: true }));
  await expectSiteAndAllTime(page);
  await expect(page).toHaveURL(/adv=/);
  await expectShown(page, ["c0a", "c0b", "c0c"]);
});

test("E2E donut other list: the parts under Other are listed on request, and each opens its requests", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await holdStill(page);
  await page.goto(home());
  const more = page.getByRole("button", { name: "4 more under Other in Open requests by category" });
  const folded = page.getByRole("list", { name: "Under Other in Open requests by category" });
  // Closed at first: the donut reads as before from afar, with "Other" and its count.
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toHaveText(/^4 more/);
  await expect(folded).toBeHidden();

  // Opened by keyboard.
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(folded).toBeVisible();
  await expect(folded.getByRole("listitem")).toHaveText([new RegExp(`^${run.name} cat 7\\s*1$`), new RegExp(`^${run.name} cat 8\\s*1$`), new RegExp(`^${run.name} cat 9\\s*1$`), /^Not set\s*1$/]);
  // What is listed adds up to "Other": four parts of one request each.
  const counts = await folded.getByRole("link").evaluateAll((links) => links.map((a) => Number(/: (\d+)$/.exec(a.getAttribute("aria-label") ?? "")?.[1])));
  expect(counts.reduce((a, n) => a + n, 0)).toBe(4);
  // It is not a menu: the page's own refresh does not wait for it, and it stays open meanwhile.
  await expect(page.locator("details[open]")).toHaveCount(0);

  // A part under Other opens its requests like any slice.
  await openList(page, folded.getByRole("link", { name: `${run.name} cat 9: 1` }));
  await expectSiteAndAllTime(page);
  await expectShown(page, ["k9"]);

  // "Not set" opens the requests without a category.
  await page.goto(home());
  await page.getByRole("button", { name: /^4 more/ }).click();
  await openList(page, page.getByRole("list", { name: "Under Other in Open requests by category" }).getByRole("link", { name: "Not set: 1" }));
  await expectShown(page, ["nocat"]);

  // Closing it again by the same button.
  await page.goto(home());
  const again = page.getByRole("button", { name: /^4 more/ });
  await again.click();
  await expect(again).toHaveAttribute("aria-expanded", "true");
  await again.click();
  await expect(again).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("list", { name: "Under Other in Open requests by category" })).toBeHidden();
});

test("E2E request inflow: the last 24 hours, 7 days and 30 days side by side, each opening its requests", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await holdStill(page);
  await page.goto(home());
  const inflow = page.getByRole("group", { name: "Request inflow" });
  await expect(inflow.getByRole("link")).toHaveText([/^1\s*Received in the last 24 hours$/, /^3\s*Received in the last 7 days$/, /^4\s*Received in the last 30 days$/]);
  // The page's Period does not move it.
  await page.goto(`${home()}&period=90d`);
  await expect(inflow.getByRole("link", { name: "4 Received in the last 30 days" })).toBeVisible();

  // The last 24 hours: the list says so in its own words, and keeps it while paging.
  await page.goto(home());
  await openList(page, inflow.getByRole("link", { name: "1 Received in the last 24 hours" }));
  await expectSiteAndAllTime(page);
  await expect(page).toHaveURL(/created=last_24_hours/);
  await expect(page).toHaveURL(/view=all/);
  const chip = page.getByRole("link", { name: "Clear the received day filter" });
  await expect(chip).toHaveText("Received in the last 24 hours ×");
  await expectShown(page, ["c0a"]);
  // The filter is in the address the list builds for its own links (the chip drops it, nothing else).
  await expect(chip).toHaveAttribute("href", /^\/requests\?(?!.*created=).*site=/);
  await chip.click();
  await expect(page).not.toHaveURL(/created=/);
  await expect(page.getByRole("link", { name: "Clear the received day filter" })).toHaveCount(0);
  await expect.poll(async () => (await shown(page)).length, { timeout: 20_000 }).toBe(14);

  // The last 7 days: the request raised 26 hours ago and the one of 3 days ago join in.
  await page.goto(home());
  await openList(page, inflow.getByRole("link", { name: "3 Received in the last 7 days" }));
  await expect(page).toHaveURL(/created=\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}/);
  await expect(page.getByRole("link", { name: "Clear the received day filter" })).toHaveText(/^Received \d+ \w+ \d{4} to \d+ \w+ \d{4} ×$/);
  await expectShown(page, ["c0a", "c0b", "nocat"]);

  // The last 30 days: and the one of 20 days ago.
  await page.goto(home());
  await openList(page, inflow.getByRole("link", { name: "4 Received in the last 30 days" }));
  await expectShown(page, ["c0a", "c0b", "c0c", "nocat"]);
});

test("E2E home tabs on Tasks: every Home section shows the tabs, with its own as the current one", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const tabs = page.getByRole("navigation", { name: "Home sections" });
  const sections: [string, string][] = [
    ["/", "My work"],
    ["/scheduler", "Scheduler"],
    ["/scheduler?tab=team", "Tech Availability Chart"],
    ["/activities", "Tasks"],
    ["/reminders", "Reminders"],
    ["/announcements", "Announcements"],
  ];
  for (const [href, label] of sections) {
    await page.goto(href);
    await expect(tabs, href).toBeVisible();
    await expect(tabs.getByRole("link"), href).toHaveText(sections.map(([, l]) => l));
    await expect(tabs.locator('[aria-current="page"]'), href).toHaveText([label]);
  }

  // The older address of Tasks leads to the same page, tabs included.
  await page.goto("/tasks");
  await expect(page).toHaveURL(/\/activities/);
  await expect(tabs.locator('[aria-current="page"]')).toHaveText(["Tasks"]);
  // Its own tools stay; the Scheduler and Reminders are reached by their tabs now.
  await expect(page.getByRole("link", { name: "My timesheet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "My reminders", exact: true })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Activity layout" })).toBeVisible();

  // From Tasks to its neighbours and back, by the tabs alone.
  await tabs.getByRole("link", { name: "Reminders" }).click();
  await expect(page).toHaveURL(/\/reminders/);
  await expect(tabs.locator('[aria-current="page"]')).toHaveText(["Reminders"]);
  await tabs.getByRole("link", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/\/activities/);
  await expect(tabs.locator('[aria-current="page"]')).toHaveText(["Tasks"]);
  await tabs.getByRole("link", { name: "Scheduler", exact: true }).click();
  await expect(page).toHaveURL(/\/scheduler$/);
  await expect(tabs.locator('[aria-current="page"]')).toHaveText(["Scheduler"]);
});
