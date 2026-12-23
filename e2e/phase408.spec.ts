// Phase 408: the solution list. A topic tree stands beside it, with a count on every topic, "No
// topic" and, for those who manage topics, New topic; choosing a topic names it in the heading and
// the breadcrumb. The list can be drawn as a table with a column chooser, a sort and rows per page
// (the rows stay the default). Every row has a gear menu and a link that opens the solution in a
// new tab. The test writes its own topics and solutions under a tag of this run and, at the end,
// moves the solutions to the trash and deletes the topics.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { holdStill, openDetails, signIn } from "./helpers";

// Letters only after the phase, so the search takes the tag as one word.
const TAG = `P408${Date.now().toString(36).slice(-6).replace(/\d/g, (d) => "abcdefghij"[Number(d)])}`;
const TOP = `E2E ${TAG} Hardware`;
const SUB = `E2E ${TAG} Printers`;
const JAM = `E2E ${TAG} Clear a paper jam`;
const TONER = `E2E ${TAG} Replace the toner`;
const VPN = `E2E ${TAG} Reconnect the VPN`;
const LIST = `/solutions?view=all&q=${TAG}`;

test.describe.configure({ mode: "serial" });

const admin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
/** The desktop copy of the tree (the phone's fold-out copy is hidden, so roles do not find it). */
const tree = (page: Page) => page.getByRole("navigation", { name: "Solution topics" });
const topicLink = (page: Page, name: string | RegExp) => tree(page).getByRole("link", { name: typeof name === "string" ? new RegExp(name) : name });
const tools = (page: Page) => page.getByRole("group", { name: "Topic tools" });
const row = (page: Page, title: string) => page.getByRole("row").filter({ hasText: title });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const crumbs = (page: Page) => page.getByRole("navigation", { name: "Breadcrumb" });
const layout = (page: Page) => page.getByRole("navigation", { name: "Layout" });
const head = (page: Page, name: string) => page.getByRole("columnheader", { name, exact: true });
const gear = (page: Page, title: string) => row(page, title).locator('details[data-menu="row-actions"]');

/** Closes a <details> drop-down that is still open, so its panel is not over what is clicked next. */
async function shut(details: Locator) {
  if (await details.evaluate((d) => (d as HTMLDetailsElement).open)) await details.locator(":scope > summary").click();
}

async function draft(page: Page, title: string) {
  await page.goto("/solutions/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Solution", { exact: true }).fill("Steps for the E2E P408 test.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

/** Ticks the rows, then moves them to a topic with the toolbar's Move. */
async function moveTo(page: Page, topic: string, ...titles: string[]) {
  for (const t of titles) await row(page, t).getByRole("checkbox").check();
  await page.locator("summary").filter({ hasText: /^Move$/ }).click();
  await page.getByLabel("Move to topic").selectOption({ label: topic });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText(`${titles.length} solution(s) updated.`)).toBeVisible();
}

test("E2E P408 the topic tree stands beside the list, with New topic for those who manage topics", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await admin(page);
  await page.goto("/solutions");
  await holdStill(page);
  await expect(tree(page)).toBeVisible();
  await expect(topicLink(page, /^All topics/)).toHaveAttribute("aria-current", "page");
  await expect(topicLink(page, /^No topic/)).toBeVisible();
  // The default address is left as it was: no layout, size or sort is written into the list's links.
  await expect(topicLink(page, /^All topics/)).toHaveAttribute("href", "/solutions?view=published");
  await expect(layout(page).getByRole("link", { name: "List view" })).toHaveAttribute("href", "/solutions?view=published&layout=table");
  await expect(crumbs(page)).toHaveCount(0);
  await expect(heading(page, "Published")).toBeVisible();

  // New topic, at the top.
  const newTopic = page.locator('details[data-menu="new-topic"]');
  await openDetails(newTopic);
  await newTopic.getByLabel("Topic name").fill(TOP);
  await newTopic.getByRole("button", { name: "Add topic" }).click();
  await expect(newTopic.getByText("Topic added.")).toBeVisible();
  // It is in the tree at once, with nothing in it yet.
  await expect(topicLink(page, TOP)).toHaveText(new RegExp(`${TOP}\\s*0$`));

  // And one inside it.
  await openDetails(newTopic);
  await newTopic.getByLabel("Topic name").fill(SUB);
  await newTopic.getByLabel("Inside").selectOption({ label: TOP });
  await newTopic.getByRole("button", { name: "Add topic" }).click();
  // The topic above it folds it away until it is unfolded: "Expand all" shows every topic.
  await expect(async () => {
    await tree(page).getByRole("button", { name: "Expand all" }).click();
    await expect(topicLink(page, SUB)).toBeVisible({ timeout: 3000 });
  }).toPass();

  // A name used already in the same place is refused, in the form.
  await openDetails(newTopic);
  await newTopic.getByLabel("Topic name").fill(TOP);
  await newTopic.getByLabel("Inside").selectOption({ label: "Top level" });
  await newTopic.getByRole("button", { name: "Add topic" }).click();
  await expect(newTopic.getByText("A topic with this name already exists here.")).toBeVisible();

  // The way to the topics page and to the trash.
  await expect(tools(page).getByRole("link", { name: "Manage topics" })).toHaveAttribute("href", "/solutions/topics");
  await expect(tools(page).getByRole("link", { name: "Trash" })).toBeVisible();

  // A technician who may not manage topics sees the tree, and no New topic.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto("/solutions");
  await expect(tree(tech)).toBeVisible();
  await expect(topicLink(tech, /^All topics/)).toBeVisible();
  await expect(tech.locator('details[data-menu="new-topic"]')).toHaveCount(0);
  await expect(tech.getByRole("button", { name: "Add topic" })).toHaveCount(0);
  await expect(tech.getByRole("link", { name: "Manage topics" })).toHaveCount(0);
  await expect(tools(tech).getByRole("link", { name: "Trash" })).toBeVisible();
  await ctx.close();
});

test("E2E P408 a topic counts its solutions, and the heading and breadcrumb name the topic chosen", async ({ page }) => {
  test.setTimeout(240_000);
  await admin(page);
  await draft(page, JAM);
  await draft(page, TONER);
  await draft(page, VPN);

  await page.goto(LIST);
  await holdStill(page);
  await expect(row(page, JAM)).toBeVisible();
  // Nothing is filed yet: all three are under "No topic".
  await expect(topicLink(page, /^All topics/)).toHaveText(/All topics\s*3$/);
  await expect(topicLink(page, /^No topic/)).toHaveText(/No topic\s*3$/);
  await expect(topicLink(page, TOP)).toHaveText(new RegExp(`${TOP}\\s*0$`));

  await moveTo(page, SUB, JAM, TONER);
  // A topic counts what is in its sub-topics; the counts follow the list's view and search.
  await expect(topicLink(page, TOP)).toHaveText(new RegExp(`${TOP}\\s*2$`));
  await expect(topicLink(page, /^No topic/)).toHaveText(/No topic\s*1$/);
  await expect(topicLink(page, /^All topics/)).toHaveText(/All topics\s*3$/);

  // Choosing the topic: its solutions and its sub-topics' solutions, named in the heading.
  await topicLink(page, TOP).click();
  await expect(page).toHaveURL(/[?&]topic=/);
  await expect(heading(page, `${TOP}: All`)).toBeVisible();
  await expect(crumbs(page).getByRole("link")).toHaveText(["All topics", TOP]);
  await expect(topicLink(page, TOP)).toHaveAttribute("aria-current", "page");
  await expect(row(page, JAM)).toBeVisible();
  await expect(row(page, TONER)).toBeVisible();
  await expect(row(page, VPN)).toHaveCount(0);
  // The view and the search stay.
  expect(page.url()).toContain("view=all");
  expect(page.url()).toContain(`q=${TAG}`);

  // The chosen topic is unfolded: its sub-topic is one click away, and the breadcrumb leads back.
  await expect(topicLink(page, SUB)).toHaveText(new RegExp(`${SUB}\\s*2$`));
  await topicLink(page, SUB).click();
  await expect(heading(page, `${SUB}: All`)).toBeVisible();
  await expect(crumbs(page).getByRole("link")).toHaveText(["All topics", TOP, SUB]);
  await crumbs(page).getByRole("link", { name: TOP }).click();
  await expect(heading(page, `${TOP}: All`)).toBeVisible();

  // Another view keeps the topic, and the heading names both.
  await openDetails(page.locator('details[data-menu="views"]'));
  await page.getByRole("navigation", { name: "Solution views" }).getByRole("link", { name: "My drafts", exact: true }).click();
  await expect(page).toHaveURL(/view=mine/);
  await expect(page).toHaveURL(/[?&]topic=/);
  await expect(heading(page, `${TOP}: My drafts`)).toBeVisible();
  await expect(row(page, JAM)).toBeVisible();

  // "No topic" lists the solutions filed nowhere.
  await topicLink(page, /^No topic/).click();
  await expect(heading(page, "No topic: My drafts")).toBeVisible();
  await expect(crumbs(page).getByRole("link")).toHaveText(["All topics", "No topic"]);
  await expect(row(page, VPN)).toBeVisible();
  await expect(row(page, JAM)).toHaveCount(0);

  // "All topics" takes the topic out of the address, the heading and the breadcrumb.
  await topicLink(page, /^All topics/).click();
  await expect(heading(page, "My drafts")).toBeVisible();
  await expect(crumbs(page)).toHaveCount(0);
  expect(page.url()).not.toContain("topic=");
  await expect(row(page, VPN)).toBeVisible();
  await expect(row(page, JAM)).toBeVisible();

  // The topic filter of the toolbar still names the same topics, with "No topic".
  await page.goto(`${LIST}&topic=none`);
  await expect(heading(page, "No topic: All")).toBeVisible();
  await expect(row(page, VPN)).toBeVisible();
  await expect(row(page, TONER)).toHaveCount(0);
});

test("E2E P408 the list is drawn as a table on request, with its columns, sort and rows per page", async ({ page }) => {
  test.setTimeout(240_000);
  await admin(page);
  await page.goto(LIST);
  await holdStill(page);

  // The rows are the default, as they always were.
  await expect(layout(page).getByRole("link", { name: "Detail view" })).toHaveAttribute("aria-current", "page");
  await expect(head(page, "Solution ID")).toHaveCount(0);
  await expect(row(page, JAM).getByText("Comments :")).toBeAttached();
  await expect(row(page, JAM)).toContainText("Shared to");
  await expect(row(page, JAM)).toContainText("All technicians");
  expect(page.url()).not.toContain("layout=");

  // The table, with the reference's columns (the standard ones first, whatever an earlier try left).
  await layout(page).getByRole("link", { name: "List view" }).click();
  await expect(page).toHaveURL(/layout=table/);
  await openDetails(page.locator('details[data-menu="columns"]'));
  await page.locator('details[data-menu="columns"]').getByRole("button", { name: "Reset" }).click();
  await expect(head(page, "Comments")).toBeVisible();
  await shut(page.locator('details[data-menu="columns"]'));
  await expect(layout(page).getByRole("link", { name: "List view" })).toHaveAttribute("aria-current", "page");
  for (const name of ["Solution ID", "Title", "Topic", "Shared to", "Visibility", "Status", "Helpful", "Comments"]) await expect(head(page, name)).toBeVisible();
  await expect(head(page, "Author")).toHaveCount(0);
  await expect(row(page, JAM)).toContainText(SUB);
  await expect(row(page, JAM)).toContainText("All technicians");
  await expect(row(page, JAM)).toContainText("Internal");
  await expect(row(page, JAM)).toContainText("Draft");
  await expect(row(page, JAM).getByRole("link", { name: JAM })).toHaveAttribute("href", /^\/solutions\/\d+$/);

  // The column chooser: one more column, one fewer; then back to the standard ones.
  const columns = page.locator('details[data-menu="columns"]');
  await openDetails(columns);
  await expect(columns.getByRole("checkbox", { name: "Comments", exact: true })).toBeChecked();
  await expect(columns.getByRole("checkbox", { name: "Author", exact: true })).not.toBeChecked();
  await columns.getByRole("checkbox", { name: "Author", exact: true }).check();
  await columns.getByRole("checkbox", { name: "Comments", exact: true }).uncheck();
  await columns.getByRole("button", { name: "Show columns" }).click();
  await expect(head(page, "Author")).toBeVisible();
  await expect(head(page, "Comments")).toHaveCount(0);
  await openDetails(columns);
  await columns.getByRole("button", { name: "Reset" }).click();
  await expect(head(page, "Comments")).toBeVisible();
  await expect(head(page, "Author")).toHaveCount(0);
  await shut(columns);

  // A head sorts the list; a second click turns it round.
  const mine = page.getByRole("row").filter({ hasText: TAG });
  await head(page, "Title").getByRole("link").click();
  await expect(page).toHaveURL(/sort=title&dir=asc/);
  await expect(head(page, "Title")).toHaveAttribute("aria-sort", "ascending");
  await expect(mine).toHaveText([/Clear a paper jam/, /Reconnect the VPN/, /Replace the toner/]);
  await head(page, "Title").getByRole("link").click();
  await expect(page).toHaveURL(/sort=title&dir=desc/);
  await expect(head(page, "Title")).toHaveAttribute("aria-sort", "descending");
  await expect(mine).toHaveText([/Replace the toner/, /Reconnect the VPN/, /Clear a paper jam/]);

  // Table settings: the column, the order and the rows per page, kept in the address with the rest.
  const settings = page.locator('details[data-menu="table-settings"]');
  await openDetails(settings);
  await settings.getByLabel("Sort by column").selectOption({ label: "Solution ID" });
  await settings.getByLabel("Order").selectOption({ label: "Ascending" });
  await settings.getByLabel("Records per page").selectOption("10");
  await settings.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=number/);
  for (const part of ["view=all", `q=${TAG}`, "layout=table", "dir=asc", "size=10"]) expect(page.url()).toContain(part);
  await expect(head(page, "Solution ID")).toHaveAttribute("aria-sort", "ascending");
  // Written in this order: the jam, the toner, the VPN.
  await expect(mine).toHaveText([/Clear a paper jam/, /Replace the toner/, /Reconnect the VPN/]);

  // The selected rows are acted on from the table as from the rows.
  await moveTo(page, TOP, VPN);
  await expect(row(page, VPN)).toContainText(TOP);
  await expect(topicLink(page, TOP)).toHaveText(new RegExp(`${TOP}\\s*3$`));
  expect(page.url()).toContain("layout=table");

  // Back to the rows: the sort and the rows per page stay, the layout leaves the address.
  await layout(page).getByRole("link", { name: "Detail view" }).click();
  await expect(head(page, "Solution ID")).toHaveCount(0);
  await expect(row(page, JAM).getByText("Comments :")).toBeAttached();
  expect(page.url()).not.toContain("layout=");
  for (const part of ["sort=number", "dir=asc", "size=10"]) expect(page.url()).toContain(part);
  await expect(mine).toHaveText([/Clear a paper jam/, /Replace the toner/, /Reconnect the VPN/]);
});

test("E2E P408 every row has a gear menu and a link that opens the solution in a new tab", async ({ page, browser }) => {
  test.setTimeout(240_000);
  page.on("dialog", (d) => d.accept());
  await admin(page);
  await page.goto(LIST);
  await holdStill(page);
  const vpn = row(page, VPN);
  await expect(vpn).toBeVisible();
  // One tick box a row, as before.
  await expect(vpn.getByRole("checkbox")).toHaveCount(1);

  // The link is named by the solution's reference, opens a new tab and leaves the list where it is.
  const open = vpn.getByRole("link", { name: /^Open \S+ in a new tab$/ });
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("href", /^\/solutions\/\d+$/);
  const number = (await open.getAttribute("href"))!.split("/").pop()!;
  const [tab] = await Promise.all([page.context().waitForEvent("page"), open.click()]);
  await expect(tab.getByRole("heading", { level: 1, name: VPN })).toBeVisible();
  await tab.close();
  expect(page.url()).toContain(`q=${TAG}`);

  // The gear: Edit, Forward, Print and Move to trash.
  const menu = gear(page, VPN);
  await expect(menu.locator(":scope > summary")).toHaveAttribute("aria-label", /^Actions for \S+$/);
  await openDetails(menu);
  await expect(menu.getByRole("link", { name: "Edit" })).toHaveAttribute("href", `/solutions/${number}/edit`);
  await expect(menu.getByRole("link", { name: "Forward" })).toHaveAttribute("href", `/solutions/${number}?compose=forward#forward`);
  await expect(menu.getByRole("link", { name: "Print" })).toHaveAttribute("href", `/print/solutions/${number}`);
  await expect(menu.getByRole("link", { name: "Print" })).toHaveAttribute("target", "_blank");
  await expect(menu.getByRole("button", { name: "Restore from trash" })).toHaveCount(0);
  // Escape closes it, as the console's other menus.
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open", "");

  // Edit opens the solution's form.
  await openDetails(menu);
  await menu.getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(new RegExp(`/solutions/${number}/edit`));
  await expect(page.getByLabel("Title")).toHaveValue(VPN);

  // Move to trash takes this row alone, and the list stays where it was.
  await page.goto(LIST);
  await openDetails(gear(page, VPN));
  await gear(page, VPN).getByRole("button", { name: "Move to trash" }).click();
  await expect(row(page, VPN)).toHaveCount(0);
  await expect(row(page, JAM)).toBeVisible();
  await expect(row(page, TONER)).toBeVisible();
  expect(page.url()).toContain(`q=${TAG}`);

  // In the trash the menu offers Restore, and Print; nothing that changes the text.
  await tools(page).getByRole("link", { name: "Trash" }).click();
  await expect(page).toHaveURL(/view=trash/);
  await expect(heading(page, "Trash")).toBeVisible();
  await expect(tools(page).getByRole("link", { name: "Trash" })).toHaveAttribute("aria-current", "page");
  await expect(row(page, VPN)).toBeVisible();
  await expect(row(page, JAM)).toHaveCount(0);
  await openDetails(gear(page, VPN));
  await expect(gear(page, VPN).getByRole("link", { name: "Edit" })).toHaveCount(0);
  await expect(gear(page, VPN).getByRole("link", { name: "Forward" })).toHaveCount(0);
  await expect(gear(page, VPN).getByRole("button", { name: "Move to trash" })).toHaveCount(0);
  await expect(gear(page, VPN).getByRole("link", { name: "Print" })).toBeVisible();
  await gear(page, VPN).getByRole("button", { name: "Restore from trash" }).click();
  await expect(row(page, VPN)).toHaveCount(0);
  await page.goto(LIST);
  await expect(row(page, VPN)).toBeVisible();

  // The table layout has both too.
  await page.goto(`${LIST}&layout=table`);
  await expect(gear(page, VPN)).toHaveCount(1);
  await expect(row(page, VPN).getByRole("link", { name: /^Open \S+ in a new tab$/ })).toHaveAttribute("target", "_blank");
  await openDetails(gear(page, VPN));
  await expect(gear(page, VPN).getByRole("button", { name: "Move to trash" })).toBeVisible();

  // A technician who may neither edit nor delete someone else's solution gets Forward and Print only.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto(LIST);
  await expect(row(tech, VPN)).toBeVisible();
  await openDetails(gear(tech, VPN));
  await expect(gear(tech, VPN).getByRole("link", { name: "Forward" })).toBeVisible();
  await expect(gear(tech, VPN).getByRole("link", { name: "Print" })).toBeVisible();
  await expect(gear(tech, VPN).getByRole("link", { name: "Edit" })).toHaveCount(0);
  await expect(gear(tech, VPN).getByRole("button", { name: "Move to trash" })).toHaveCount(0);
  await expect(row(tech, VPN).getByRole("link", { name: /^Open \S+ in a new tab$/ })).toBeVisible();
  await ctx.close();
});

test("E2E P408 the list and its tree fit a phone", async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
  const page = await ctx.newPage();
  await admin(page);
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  for (const path of [LIST, `${LIST}&layout=table`]) {
    await page.goto(path);
    await page.waitForLoadState("load");
    expect(await sideways(), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    // The tree is folded away under its own line, and unfolds to the same topics.
    const fold = tree(page).locator("details").first();
    await openDetails(fold);
    await expect(fold.getByRole("link", { name: /^All topics/ })).toBeVisible();
    await expect(tools(page).getByRole("link", { name: "Trash" })).toBeVisible();
    // An open row menu stays inside the window too.
    await openDetails(gear(page, JAM));
    await expect(gear(page, JAM).getByRole("link", { name: "Print" })).toBeVisible();
    expect(await sideways(), `${path} scrolls sideways with a row menu open`).toBeLessThanOrEqual(0);
  }
  await ctx.close();
});

test("E2E P408 an emptied topic can be deleted, and the tree loses it", async ({ page }) => {
  test.setTimeout(180_000);
  page.on("dialog", (d) => d.accept());
  await admin(page);
  await page.goto(LIST);
  await holdStill(page);
  await expect(topicLink(page, TOP)).toHaveText(new RegExp(`${TOP}\\s*3$`));

  // The toolbar's Delete still takes every ticked row.
  for (const t of [JAM, TONER, VPN]) await row(page, t).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("3 solution(s) updated.")).toBeVisible();
  await expect(row(page, JAM)).toHaveCount(0);
  // The view's count follows: nothing of the topic is left in All, all of it is in the Trash.
  await expect(topicLink(page, TOP)).toHaveText(new RegExp(`${TOP}\\s*0$`));
  await tools(page).getByRole("link", { name: "Trash" }).click();
  await expect(page).toHaveURL(/view=trash/);
  await expect(topicLink(page, TOP)).toHaveText(new RegExp(`${TOP}\\s*3$`));

  // The topics page deletes a topic with nothing live in it: the sub-topic first, then its parent.
  await page.goto("/solutions/topics");
  for (const name of [SUB, TOP]) {
    // The innermost line that names the topic.
    const line = page.locator("div.justify-between").filter({ hasText: name }).last();
    await line.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(0);
  }
  await page.goto("/solutions");
  await expect(tree(page)).toBeVisible();
  await expect(topicLink(page, TOP)).toHaveCount(0);
});
