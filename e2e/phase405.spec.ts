// Phase 405: the search box's module picker, its field filters with the "Narrow down your search"
// hints and help, archived requests, consumables, software and maintenance in the results, the
// links from a group of results to its module's list, solutions, contracts and purchase orders in
// the Recent menu, and on the request list the created From and To boxes and the references its
// search reads. The records are made by e2e/p405-tasks.ts under a word of this run's own, and
// removed again by it.
import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { holdStill, openDetails, signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p405-tasks.ts", ...args], { encoding: "utf8", shell: true });

type Made = { name: string; closed: string; requests: Record<"live" | "old" | "closed" | "archived", number>; consumable: string; licence: string; schedule: string; contract: string; order: string; solution: number };
const RUN = `R${Date.now().toString(36)}`;
/** "E2E P405 <run>": in the name of every record of this run, and of nothing else. */
const WORDS = `E2E P405 ${RUN}`;
let made: Made;

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  const out = task("on", RUN);
  made = JSON.parse(out.slice(out.indexOf("P405 {") + "P405 ".length)) as Made;
});
test.afterAll(() => {
  task("off");
});

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const search = (q: string, module = "") => `/search?q=${encodeURIComponent(q)}${module ? `&in=${module}` : ""}`;
const heading = (within: Locator, name: string) => within.getByRole("heading", { name, exact: true });
/** The link of one of the run's records, by its name: no two of them share an ending. */
const record = (within: Locator | Page, name: string) => within.getByRole("link", { name: `${WORDS} ${name}` });

/** Puts the caret in the header's search box with "/" (pressed again if the page had not finished loading its scripts). */
async function focusSearch(page: Page) {
  const box = page.locator("header").getByLabel("Search everything");
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(box).toBeFocused({ timeout: 1000 });
  }).toPass();
  return box;
}

test("the module picker beside the search box searches one module, and every module again", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/");
  const box = await focusSearch(page);
  const main = page.getByRole("main");

  // Every module by default: the address carries the words alone, as it did before the picker.
  await box.fill(WORDS);
  await box.press("Enter");
  await expect(page).toHaveURL((url) => url.pathname === "/search" && url.searchParams.get("q") === WORDS && !url.searchParams.has("in"));
  for (const name of ["Requests", "Archived requests", "Consumables", "Software", "Contracts", "Purchase orders", "Maintenance"]) await expect(heading(main, name)).toBeVisible();

  // One module from the header.
  const header = page.locator("header");
  await focusSearch(page);
  await header.getByLabel("Look in").selectOption({ label: "Contracts" });
  await header.getByLabel("Search everything").fill(WORDS);
  await header.getByLabel("Search everything").press("Enter");
  await expect(page).toHaveURL(/\/search\?q=[^&]+&in=contracts$/);
  await expect(heading(main, "Contracts")).toBeVisible();
  await expect(record(main, "lease")).toBeVisible();
  for (const name of ["Requests", "Archived requests", "Consumables", "Purchase orders"]) await expect(heading(main, name)).toHaveCount(0);

  // The page's own picker shows the module searched, and widens the search again.
  const picker = main.getByLabel("Look in");
  await expect(picker).toHaveValue("contracts");
  await picker.selectOption({ label: "All modules" });
  await main.getByRole("button", { name: "Search", exact: true }).click();
  // (Sent before the page's scripts ran, the form names the field with nothing in it: every module all the same.)
  await expect(page).toHaveURL((url) => url.pathname === "/search" && !url.searchParams.get("in"));
  await expect(heading(main, "Requests")).toBeVisible();
  await expect(heading(main, "Contracts")).toBeVisible();

  // A module that does not exist is every module; nothing breaks.
  await page.goto(search(WORDS, "no-such-module"));
  await expect(main.getByLabel("Look in")).toHaveValue("");
  await expect(heading(main, "Contracts")).toBeVisible();
});

test("the box offers field filters under 'Narrow down your search', by keyboard and by mouse, with help", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/");
  const header = page.locator("header");
  const hints = header.locator("[data-search-hints]");
  const box = await focusSearch(page);

  // An empty box shows the hints; the reference's six first.
  await expect(hints.getByText("Narrow down your search")).toBeVisible();
  await expect(hints.getByRole("option")).toHaveCount(7);
  await expect(hints.getByRole("option", { name: "request id: request id", exact: true })).toBeVisible();
  await expect(hints.getByRole("option", { name: "created date between: date-date", exact: true })).toBeVisible();

  // Typing puts them away; the down arrow brings them back, marks one, and Enter writes it.
  await box.fill(`${WORDS} `);
  await expect(hints).toHaveCount(0);
  await box.press("ArrowDown");
  await expect(box).toHaveAttribute("aria-activedescendant", "global-search-hints-0");
  await box.press("ArrowDown");
  await expect(hints.getByRole("option", { name: "status: status name", exact: true })).toHaveAttribute("aria-selected", "true");
  await box.press("Enter");
  await expect(box).toHaveValue(`${WORDS} status: `);
  await expect(hints).toHaveCount(0);
  await expect(box).toBeFocused();
  await page.keyboard.type(made.closed);
  await page.keyboard.press("Enter");

  // The filter narrows requests, live and archived, and no other module answers.
  const main = page.getByRole("main");
  await expect(page).toHaveURL(/\/search\?q=/);
  await expect(main.getByRole("list", { name: "Filters applied" })).toContainText(`Status: ${made.closed}`);
  await expect(record(main, "closed copier")).toBeVisible();
  await expect(record(main, "archived plotter")).toBeVisible();
  await expect(record(main, "live printer")).toHaveCount(0);
  await expect(record(main, "old scanner")).toHaveCount(0);
  await expect(heading(main, "Consumables")).toHaveCount(0);
  await expect(heading(main, "Contracts")).toHaveCount(0);

  // The link opens the request list with the same filter.
  await holdStill(page);
  await main.getByRole("link", { name: "Open these in the requests list", exact: true }).click();
  await expect(page).toHaveURL(/\/requests\?.*cs_status=/);
  await expect(record(page, "closed copier")).toBeVisible();
  await expect(record(page, "live printer")).toHaveCount(0);

  // By mouse: the help, the further filters under "More...", and a hint pressed.
  await page.goto("/");
  const again = await focusSearch(page);
  await hints.getByRole("button", { name: "How to search" }).click();
  await expect(hints.locator("[data-search-help]")).toContainText("A field filter narrows requests");
  await hints.getByRole("option", { name: "More..." }).click();
  await expect(hints.getByRole("option", { name: "priority: priority name", exact: true })).toBeVisible();
  await expect(hints.getByRole("option", { name: "created date before: date", exact: true })).toBeVisible();
  await hints.getByRole("option", { name: "created date between: date-date", exact: true }).click();
  await expect(again).toHaveValue("created date between: ");
  await expect(again).toBeFocused();
  // Escape closes the hints first, then the box.
  await again.press("ArrowDown");
  await expect(hints).toBeVisible();
  await again.press("Escape");
  await expect(hints).toHaveCount(0);

  // Created days: a span holds both its ends.
  await page.goto(search(`${WORDS} created date between: 2019-03-10..2019-03-11`));
  await expect(main.getByRole("list", { name: "Filters applied" })).toContainText("Created from 10 Mar 2019 to 11 Mar 2019");
  await expect(record(main, "old scanner")).toBeVisible();
  await expect(record(main, "archived plotter")).toBeVisible();
  await expect(record(main, "closed copier")).toHaveCount(0);
  await expect(record(main, "live printer")).toHaveCount(0);
  await page.goto(search(`${WORDS} created date after: 2019-03-11 created date before: 2019-03-13`));
  await expect(record(main, "closed copier")).toBeVisible();
  await expect(record(main, "old scanner")).toHaveCount(0);

  // A filter that cannot be read searches nothing and says which.
  await page.goto(search(`${WORDS} created date: someday`));
  await expect(main.getByRole("alert")).toContainText("Nothing was searched: a filter could not be read.");
  await expect(main.getByRole("alert")).toContainText("someday");
  await expect(heading(main, "Requests")).toHaveCount(0);

  // In a module that takes no filters nothing is searched, and the page offers requests.
  await page.goto(search(`${WORDS} status: ${made.closed}`, "contracts"));
  await expect(main.getByText("Field filters narrow requests only")).toBeVisible();
  await expect(heading(main, "Contracts")).toHaveCount(0);
  await main.getByRole("link", { name: "Search requests" }).click();
  await expect(page).toHaveURL(/&in=requests$/);
  await expect(record(main, "closed copier")).toBeVisible();

  // The page keeps the same help beside its own box.
  await main.getByText("Narrow down your search").click();
  await expect(main.locator("details[data-search-help]")).toContainText("created date between:");
});

test("consumables, software and maintenance are found, and a licence key never is", async ({ page }) => {
  await asAdmin(page);
  const main = page.getByRole("main");
  await page.goto(search(WORDS));
  await expect(heading(main, "Consumables")).toBeVisible();
  await expect(heading(main, "Software")).toBeVisible();
  await expect(heading(main, "Maintenance")).toBeVisible();
  // Six to a module here: the first of the eight consumables by name.
  await expect(record(main, "spare 1")).toBeVisible();
  await expect(record(main, "seats")).toHaveAttribute("href", `/assets/software/licenses/${made.licence}`);
  await expect(record(main, "suite")).toHaveAttribute("href", /^\/assets\/software\?q=/);
  await expect(record(main, "weekly backup")).toHaveAttribute("href", `/maintenance/${made.schedule}`);
  await expect(main).not.toContainText("E2E-P405-KEY");

  // Each alone.
  await page.goto(search(WORDS, "consumables"));
  await expect(heading(main, "Consumables")).toBeVisible();
  await expect(heading(main, "Software")).toHaveCount(0);
  // Searched alone, a module shows more than six: all eight here.
  await expect(record(main, "spare 7")).toBeVisible();
  await expect(record(main, "toner")).toHaveAttribute("href", `/assets/consumables/${made.consumable}`);
  await page.goto(search(WORDS, "software"));
  await expect(record(main, "seats")).toBeVisible();
  await expect(heading(main, "Consumables")).toHaveCount(0);
  await page.goto(search(WORDS, "maintenance"));
  await record(main, "weekly backup").click();
  await expect(page).toHaveURL(new RegExp(`/maintenance/${made.schedule}$`));

  // The key of a licence is not something the search reads.
  // (The solution search reads its words one by one, so solutions with the run's word may still show.)
  await page.goto(search(`E2E-P405-KEY-${RUN}`));
  await expect(main.getByRole("heading", { name: "Search", exact: true })).toBeVisible();
  await expect(heading(main, "Software")).toHaveCount(0);
  await expect(record(main, "seats")).toHaveCount(0);
  await page.goto(search(`E2E-P405-KEY-${RUN}`, "software"));
  await expect(main.getByText(/Nothing found for/)).toBeVisible();
  await main.getByRole("link", { name: "Search every module" }).click();
  await expect(page).toHaveURL((url) => !url.searchParams.has("in"));
});

test("archived requests are found in a group of their own, which opens the archived view", async ({ page }) => {
  await asAdmin(page);
  const main = page.getByRole("main");
  await page.goto(search(WORDS, "archived"));
  await expect(heading(main, "Archived requests")).toBeVisible();
  await expect(heading(main, "Requests")).toHaveCount(0);
  await expect(record(main, "archived plotter")).toHaveAttribute("href", `/requests/${made.requests.archived}`);
  await expect(record(main, "live printer")).toHaveCount(0);

  await page.goto(search(WORDS, "requests"));
  await expect(heading(main, "Requests")).toBeVisible();
  await expect(record(main, "live printer")).toBeVisible();
  await expect(record(main, "archived plotter")).toHaveCount(0);

  // By its number too, from every module.
  await page.goto(search(`#${made.requests.archived}`));
  await expect(record(main, "archived plotter")).toBeVisible();

  await holdStill(page);
  await page.goto(search(WORDS, "archived"));
  await main.getByRole("link", { name: "Open these in the archived requests list", exact: true }).click();
  await expect(page).toHaveURL(/\/requests\?view=archived/);
  await expect(record(page, "archived plotter")).toBeVisible();
  await expect(record(page, "live printer")).toHaveCount(0);
});

test("every group links to its module's list with the same words", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const main = page.getByRole("main");
  const results = search(WORDS);

  // More consumables match than the six shown: "Show all".
  await page.goto(results);
  await expect(record(main, "spare 7")).toHaveCount(0);
  await main.getByRole("link", { name: "Show all consumables", exact: true }).click();
  await expect(page).toHaveURL(/\/assets\/consumables\?q=/);
  await expect(record(page, "spare 7")).toBeVisible();
  await expect(record(page, "toner")).toBeVisible();

  await page.goto(results);
  await main.getByRole("link", { name: "Open these in the contracts list", exact: true }).click();
  await expect(page).toHaveURL(/\/contracts\?view=all&q=/);
  await expect(page.getByRole("searchbox", { name: "Search contracts" })).toHaveValue(WORDS);
  await expect(record(page, "lease")).toBeVisible();
  await expect(page.getByText(`Search: ${WORDS}`)).toBeVisible();

  await page.goto(results);
  await main.getByRole("link", { name: "Open these in the software list", exact: true }).click();
  await expect(page).toHaveURL(/\/assets\/software\?q=/);
  await expect(page.getByText(`Name has: ${WORDS}`)).toBeVisible();
  await expect(page.getByText(`${WORDS} suite`).first()).toBeVisible();
  await expect(page.getByText(`${WORDS} seats`).first()).toBeVisible();

  // Maintenance lists one kind at a time: the link names the kind that has the match.
  await page.goto(results);
  await main.getByRole("link", { name: "Requests maintenance", exact: true }).click();
  await expect(page).toHaveURL(/\/maintenance\?module=requests&q=/);
  await expect(page.getByRole("searchbox", { name: "Search maintenance" })).toHaveValue(WORDS);
  await expect(page.getByText(`${WORDS} weekly backup`).first()).toBeVisible();

  await page.goto(results);
  await main.getByRole("link", { name: "Open these in the purchase orders list", exact: true }).click();
  await expect(page).toHaveURL(/\/purchases\?view=all&q=/);
  await expect(page.getByText(`${WORDS} laptops`).first()).toBeVisible();

  await holdStill(page);
  await page.goto(results);
  await main.getByRole("link", { name: "Open these in the requests list", exact: true }).click();
  await expect(page).toHaveURL(/\/requests\?view=all&range=all/);
  for (const name of ["live printer", "old scanner", "closed copier"]) await expect(record(page, name)).toBeVisible();
  await expect(record(page, "archived plotter")).toHaveCount(0);
});

test("a technician finds only what their modules show, and is not offered a module they may not search", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  const main = page.getByRole("main");
  // Asked for by address: People is not theirs to search, so the page falls back to every module they may view.
  await page.goto(search(WORDS, "people"));
  const picker = main.getByLabel("Look in");
  await expect(picker).toHaveValue("");
  await expect(picker.locator("option", { hasText: "People" })).toHaveCount(0);
  await expect(picker.locator("option", { hasText: "Contracts" })).toHaveCount(1);
  await expect(heading(main, "People")).toHaveCount(0);
  // The requests are another technician's, in none of their groups: not found, live or archived, by words, filter or number.
  await expect(record(main, "lease")).toBeVisible();
  await expect(record(main, "live printer")).toHaveCount(0);
  await expect(record(main, "archived plotter")).toHaveCount(0);
  await page.goto(search(`${WORDS} status: ${made.closed}`));
  await expect(main.getByText(/Nothing found for/)).toBeVisible();
  await page.goto(search(`#${made.requests.old}`, "requests"));
  await expect(record(main, "old scanner")).toHaveCount(0);
  await holdStill(page);
  await page.goto(`/requests?view=all&range=all&q=${encodeURIComponent(`#${made.requests.old}`)}`);
  await expect(page.getByRole("main")).toBeVisible();
  await expect(record(page, "old scanner")).toHaveCount(0);
  await ctx.close();
});

test("the Recent menu lists solutions, contracts and purchase orders the person opened", async ({ page }) => {
  await asAdmin(page);
  for (const [path, name] of [
    [`/solutions/${made.solution}`, "clear a jam"],
    [`/contracts/${made.contract}`, "lease"],
    [`/purchases/${made.order}`, "laptops"],
  ]) {
    await page.goto(path);
    await expect(page.getByText(`${WORDS} ${name}`).first()).toBeVisible();
  }
  await page.goto("/");
  const recent = page.locator('details[data-menu="recent"]');
  await openDetails(recent);
  const list = recent.getByRole("list", { name: "Recently viewed" });
  const entry = (name: string) => list.getByRole("link").filter({ hasText: `${WORDS} ${name}` });
  await expect(entry("laptops")).toContainText("Purchase order");
  await expect(entry("lease")).toContainText("Contract");
  await expect(entry("clear a jam")).toContainText("Solution");
  // Newest first.
  await expect(list.getByRole("link").first()).toContainText(`${WORDS} laptops`);
  await expect(entry("clear a jam")).toHaveAttribute("href", `/solutions/${made.solution}`);
  await entry("lease").click();
  await expect(page).toHaveURL(new RegExp(`/contracts/${made.contract}$`));
});

test("the request list filters by created From and To, and its search reads references", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  await holdStill(page);
  await page.goto(`/requests?view=all&range=all&q=${encodeURIComponent(WORDS)}`);
  for (const name of ["live printer", "old scanner", "closed copier"]) await expect(record(page, name)).toBeVisible();
  const panel = page.locator('details:has(> summary[aria-label="Filter"])');
  const from = page.getByLabel("Created from", { exact: true });
  const to = page.getByLabel("Created to", { exact: true });
  const apply = async (a: string, b: string) => {
    await openDetails(panel);
    await from.fill(a);
    await to.fill(b);
    await panel.getByRole("button", { name: "Apply", exact: true }).click();
  };

  // Both days, both included: one value in the address, and the boxes themselves leave it.
  await apply("2019-03-10", "2019-03-11");
  await expect(page).toHaveURL(/[?&]created=2019-03-10\.\.2019-03-11(&|$)/);
  await expect(page).not.toHaveURL(/created_(from|to)/);
  await expect(page).toHaveURL(/view=all/);
  await expect(page).toHaveURL(/range=all/);
  await expect(record(page, "old scanner")).toBeVisible();
  await expect(record(page, "closed copier")).toHaveCount(0);
  await expect(record(page, "live printer")).toHaveCount(0);
  await expect(page.getByText(/10 Mar 2019 to 11 Mar 2019/).first()).toBeVisible();
  // The panel shows what is set.
  await openDetails(panel);
  await expect(from).toHaveValue("2019-03-10");
  await expect(to).toHaveValue("2019-03-11");

  // The days the wrong way round are put right.
  await apply("2019-03-12", "2019-03-10");
  await expect(page).toHaveURL(/[?&]created=2019-03-10\.\.2019-03-12(&|$)/);
  await expect(record(page, "old scanner")).toBeVisible();
  await expect(record(page, "closed copier")).toBeVisible();

  // To alone: everything up to that day. The From box stays empty.
  await apply("", "2019-03-10");
  await expect(page).toHaveURL(/[?&]created=2000-01-01\.\.2019-03-10(&|$)/);
  await expect(record(page, "old scanner")).toBeVisible();
  await expect(record(page, "closed copier")).toHaveCount(0);
  await expect(page.getByText(/up to 10 Mar 2019/).first()).toBeVisible();
  await openDetails(panel);
  await expect(from).toHaveValue("");
  await expect(to).toHaveValue("2019-03-10");

  // From alone: from that day to today.
  await apply("2019-03-12", "");
  await expect(page).toHaveURL(/[?&]created=2019-03-12\.\.\d{4}-\d{2}-\d{2}(&|$)/);
  await expect(record(page, "closed copier")).toBeVisible();
  await expect(record(page, "live printer")).toBeVisible();
  await expect(record(page, "old scanner")).toHaveCount(0);

  // Both emptied: the filter is gone, and nothing of it stays in the address.
  await apply("", "");
  await expect(page).not.toHaveURL(/created/);
  for (const name of ["live printer", "old scanner", "closed copier"]) await expect(record(page, name)).toBeVisible();

  // The list's search reads a reference as the global search does: "#12", and the prefix without its hyphen.
  await page.goto(`/requests?view=all&range=all&q=${encodeURIComponent(`#${made.requests.old}`)}`);
  await expect(record(page, "old scanner")).toBeVisible();
  await expect(record(page, "live printer")).toHaveCount(0);
  // The request's own reference, as the search page prints it ("INC-12"), gives the prefix in use here.
  await page.goto(search(WORDS, "requests"));
  const main = page.getByRole("main");
  const ref = (await main.locator("li").filter({ has: record(page, "old scanner") }).locator("span").first().textContent()) ?? "";
  const letters = ref.replace(/[^a-z]/gi, "");
  expect(letters).not.toBe("");
  await page.goto(`/requests?view=all&range=all&q=${encodeURIComponent(`${letters.toLowerCase()} ${made.requests.old}`)}`);
  await expect(record(page, "old scanner")).toBeVisible();
  await expect(record(page, "closed copier")).toHaveCount(0);
  // Letters that are no request prefix stay words.
  await page.goto(`/requests?view=all&range=all&q=${encodeURIComponent(`floor ${made.requests.old}`)}`);
  await expect(page.getByRole("main")).toBeVisible();
  await expect(record(page, "old scanner")).toHaveCount(0);
});
