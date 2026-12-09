// Phase 358: the portal's Dashboard tab. A requester sees their own figures: tiles whose numbers
// are the totals of the lists they open, their requests by status in the portal's wording, per
// month and (where requesters are shown it) by category, and the average time to resolve. The
// overdue tile and the category chart follow the requester layout; a request raised for a colleague
// is not counted; the tab is ticked in Setup and the page reads on a phone.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// A requester of this run alone: nobody else's requests are theirs, and a retry gets a new person.
const email = `e2e-p358-${Date.now().toString(36)}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p358", ...args], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P358 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

type Made = { tag: string; subjects: { open: string; late: string; confirm: string; closed: string; forColleague: string }; hardware: string; access: string };
let tag = "";

test.afterAll(() => {
  // Puts the portal's tabs and the requester layout back, should the test stop half way.
  task("off", tag || "-");
});

const modules = (page: Page) => page.getByRole("navigation", { name: "Modules" });
const figures = (page: Page) => page.getByRole("list", { name: "My figures" });
const tile = (page: Page, label: string) => figures(page).getByRole("link", { name: new RegExp(`^${label}`) });
const card = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });

/** Opens a tile and checks its list: the address, the filter's chip, and exactly these requests. */
async function opens(page: Page, label: string, address: string, chip: string, listed: string[], all: string[]) {
  await page.goto("/portal/dashboard");
  await tile(page, label).click();
  await expect(page).toHaveURL(new RegExp(`/portal/requests\\?${address.replace(/[?&]/g, "\\$&")}$`), { timeout: 60_000 });
  await expect(page.getByRole("link", { name: `Clear the ${chip} filter` })).toBeVisible({ timeout: 60_000 });
  for (const subject of all) await expect(page.getByRole("link", { name: subject })).toHaveCount(listed.includes(subject) ? 1 : 0);
}

test("a requester reads their own figures on the Dashboard tab and opens the matching lists", async ({ page, browser }) => {
  test.setTimeout(360_000);
  const made = task<Made>("make", email);
  tag = made.tag;
  const s = made.subjects;
  const all = Object.values(s);
  task("tab", "off");
  task("layout", "plain");

  await signIn(page, email, password);
  // With the tab off there is no Dashboard tab; the address answers, as the other tabs' do.
  await page.goto("/portal/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: "My dashboard" })).toBeVisible({ timeout: 60_000 });
  await expect(modules(page).getByRole("link", { name: "Dashboard" })).toHaveCount(0);

  // Ticked: the tab comes right after Home.
  task("tab", "on");
  await page.reload();
  const tabLinks = modules(page).getByRole("link");
  await expect(tabLinks.nth(0)).toHaveText("Home", { timeout: 60_000 });
  await expect(tabLinks.nth(1)).toHaveText("Dashboard");
  await expect(tabLinks.nth(1)).toHaveAttribute("aria-current", "page");

  // The tiles: the request raised for the colleague is not counted, and with no due date on the
  // requester layout there is no Overdue tile.
  await expect(tile(page, "My open requests")).toHaveText(/My open requests\s*2\s*Not completed yet/);
  await expect(tile(page, "Waiting on me")).toHaveText(/Waiting on me\s*1\s*Resolved: please confirm/);
  await expect(tile(page, "Closed in the last 30 days")).toHaveText(/Closed in the last 30 days\s*1\s*Completed or cancelled/);
  await expect(tile(page, "Overdue")).toHaveCount(0);
  await expect(page.getByText("Only the requests raised for you are counted here.")).toBeVisible();

  // By status, in the portal's wording, each with its count.
  const status = card(page, "My requests by status");
  await expect(status).toContainText("4 requests in all");
  await expect(status.getByRole("listitem").filter({ hasText: "Open" })).toContainText(/Open\s*2\s*\(50%\)/);
  await expect(status.getByRole("listitem").filter({ hasText: "Resolved: please confirm" })).toContainText(/1\s*\(25%\)/);
  await expect(status.getByRole("listitem").filter({ hasText: "Closed" })).toContainText(/1\s*\(25%\)/);
  await expect(status.getByRole("img")).toHaveAttribute("aria-label", /Open 2, Resolved: please confirm 1, Closed 1/);

  // Per month: six months, this one last with the four requests, as a drawing and as a table.
  const months = card(page, "Raised per month");
  await expect(months).toContainText("4 in the last 6 months");
  await expect(months.getByRole("img", { name: "Column chart: Requests raised per month" })).toBeVisible();
  const monthRows = months.getByRole("table").locator("tbody tr");
  await expect(monthRows).toHaveCount(6);
  await expect(monthRows.nth(5).getByRole("cell")).toHaveText("4");
  await expect(monthRows.nth(4).getByRole("cell")).toHaveText("0");

  // The closed request was resolved an hour after it was raised.
  const resolve = card(page, "Average time to resolve");
  await expect(resolve).toContainText("1 hour");
  await expect(resolve).toContainText("Across 1 request.");
  // Requesters are not shown the category: no chart of it, and no category name on the page.
  await expect(card(page, "My requests by category")).toHaveCount(0);
  await expect(page.getByText(made.hardware)).toHaveCount(0);

  // Typed into the address, the Overdue filter is ignored while requesters are shown no due date.
  await page.goto("/portal/requests?tab=open&filter=overdue");
  await expect(page.getByRole("link", { name: s.open })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Clear the Overdue filter" })).toHaveCount(0);

  // With the due date and the category on the requester layout, both figures appear.
  await page.goto("/portal/dashboard");
  task("layout", "full");
  await page.reload();
  await expect(tile(page, "Overdue")).toHaveText(/Overdue\s*1\s*Open and past the due date/, { timeout: 60_000 });
  const categories = card(page, "My requests by category");
  const categoryRows = categories.getByRole("table").locator("tbody tr");
  await expect(categoryRows).toHaveCount(2);
  await expect(categoryRows.nth(0)).toHaveText(new RegExp(`${made.hardware}\\s*3`));
  await expect(categoryRows.nth(1)).toHaveText(new RegExp(`${made.access}\\s*1`));
  await expect(categories.getByRole("img", { name: "Bar chart: My requests by category" })).toBeVisible();

  // Each tile opens the list with its filter, holding exactly the requests it counted.
  await opens(page, "My open requests", "tab=open&filter=mine", "Raised for me", [s.open, s.late], all);
  await opens(page, "Waiting on me", "tab=closed&filter=waiting", "Waiting on me", [s.confirm], all);
  await opens(page, "Overdue", "tab=open&filter=overdue", "Overdue", [s.late], all);
  await opens(page, "Closed in the last 30 days", "tab=closed&filter=closed30", "Closed in the last 30 days", [s.closed], all);
  // Cleared, the list is "My open requests" as before, with the one raised for the colleague.
  await page.goto("/portal/requests?tab=open&filter=mine");
  await page.getByRole("link", { name: "Clear the Raised for me filter" }).click();
  await expect(page.getByRole("link", { name: s.forColleague })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: s.open })).toBeVisible();

  // On a phone: nothing wider than the screen, the tiles and the tables in view, the wide drawings left out.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/portal/dashboard");
  await expect(tile(page, "My open requests")).toBeVisible({ timeout: 60_000 });
  await expect(card(page, "Raised per month").getByRole("table")).toBeVisible();
  await expect(card(page, "Raised per month").getByRole("img")).toBeHidden();
  await expect(card(page, "My requests by status").getByRole("listitem").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Setup offers the tab with the others; unticked and saved, the tab is gone and the address still answers.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/portal-settings");
  const box = admin.getByLabel("Dashboard", { exact: true });
  await expect(box).toBeChecked({ timeout: 60_000 });
  await box.uncheck();
  await admin.locator("form").filter({ has: box }).getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible({ timeout: 60_000 });
  await admin.context().close();
  await page.goto("/portal/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: "My dashboard" })).toBeVisible({ timeout: 60_000 });
  await expect(modules(page).getByRole("link", { name: "Dashboard" })).toHaveCount(0);
  await expect(modules(page).getByRole("link", { name: "Home" })).toBeVisible();
});

test("someone who has raised nothing sees the empty text in place of the charts", async ({ page }) => {
  test.setTimeout(120_000);
  const nobody = `e2e-p358n-${Date.now().toString(36)}${E2E_DOMAIN}`;
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "user", nobody], { stdio: "inherit", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  await signIn(page, nobody, password);
  await page.goto("/portal/dashboard");
  const empty = page.getByRole("region", { name: "No requests yet" });
  await expect(empty.getByText("You have not raised any requests yet.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Your own requests at a glance.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^My open requests/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "My requests by status" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Raised per month" })).toHaveCount(0);
});
