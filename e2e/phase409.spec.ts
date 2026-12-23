// Phase 409: the request board as the reference has it. Group by (status, priority, technician,
// group, site) kept in the address; a labelled sort control with a direction on the Board, Card and
// Split layouts; the board's columns pinned and ordered per person; a status move that asks for
// what the status needs before it is made; the Board and Card layouts redrawing themselves. And on
// the problem, change and release lists: a note icon that tells a record with notes from one
// without, and a board column's "See all N in the list" address narrowing the list to that column.
// Global setup removes the "E2E " records.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { holdStill, openActions, openDetails, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const tagOf = (letter: string) => `P409${letter}${Date.now().toString(36).slice(-5)}`;

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return Number(page.url().match(/requests\/(\d+)/)![1]);
}

/** A new problem, change or release with only its title; returns its address. */
async function newRecord(page: Page, kind: "problem" | "change" | "release", title: string) {
  await page.goto(`/${kind}s/new`);
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: `Create ${kind}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

const boardOf = (page: Page, by: string) => page.getByRole("group", { name: `Requests by ${by}` });
/** The column a card is in, by the column's name ("Open" of "Open: 3 requests"). */
async function columnOf(board: Locator, page: Page, subject: string) {
  const column = board.getByRole("region").filter({ has: page.getByRole("link", { name: subject }) });
  await expect(column).toHaveCount(1);
  return ((await column.getAttribute("aria-label")) ?? "").replace(/: \d+( requests)?$/, "");
}
const groupBy = (page: Page) => page.locator('details[data-menu="group-by"]');
const sortMenu = (page: Page) => page.locator('details[data-menu="sort"]');
const columnsMenu = (page: Page) => page.locator('details[data-menu="board-columns"]');
/** Opens a menu and chooses a link in it; a navigation still under way closes menus, so it is tried again. */
async function choose(menu: Locator, link: Locator) {
  await expect(async () => {
    await openDetails(menu);
    await link.click({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

test("the request board is grouped by status, priority, technician, group or site, and the grouping stays in the address", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const tag = tagOf("G");
  const subject = `E2E ${tag} badge reader`;
  const number = await newRequest(page, subject);

  // By status unless the address says otherwise, and the address does not say "status".
  await page.goto(`/requests?view=all&q=${tag}&layout=board`);
  await expect(groupBy(page).locator(":scope > summary")).toHaveAccessibleName("Group by: Status");
  await expect(boardOf(page, "status").getByRole("link", { name: subject })).toBeVisible();
  expect(page.url()).not.toContain("by=");

  // Every grouping is offered; each draws its own columns with the card in one of them.
  await openDetails(groupBy(page));
  await expect(groupBy(page).getByRole("navigation", { name: "Group by" }).getByRole("link")).toHaveText(["Status", "Priority", "Technician", "Group", "Site"]);
  for (const [label, by] of [
    ["Technician", "technician"],
    ["Group", "group"],
    ["Site", "site"],
    ["Priority", "priority"],
  ] as const) {
    await choose(groupBy(page), groupBy(page).getByRole("link", { name: label, exact: true }));
    await expect(page).toHaveURL(new RegExp(`[?&]by=${by}(&|$)`));
    await expect(groupBy(page).locator(":scope > summary")).toHaveAccessibleName(`Group by: ${label}`);
    await expect(boardOf(page, by).getByRole("link", { name: subject })).toBeVisible();
  }

  // Grouped by priority, a move changes the priority: no dialog, the card goes to that column.
  await holdStill(page);
  const from = await columnOf(boardOf(page, "priority"), page, subject);
  const to = from === "High" ? "Low" : "High";
  await page.getByRole("combobox", { name: new RegExp(`^Move .*${number} to$`) }).selectOption({ label: to });
  await page.getByRole("button", { name: "Move", exact: true }).first().click();
  await expect(page.getByRole("region", { name: new RegExp(`^${to}: \\d+ requests$`) }).getByRole("link", { name: subject })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The grouping goes with the address: through the sort control, another layout and back.
  await choose(sortMenu(page), sortMenu(page).getByRole("navigation", { name: "Sort by" }).getByRole("link", { name: "Subject", exact: true }));
  await expect(page).toHaveURL(/sort=subject/);
  expect(page.url()).toContain("by=priority");
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Card" }).click();
  await expect(page).toHaveURL(/layout=card/);
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Board" }).click();
  await expect(page).toHaveURL(/layout=board/);
  await expect(groupBy(page).locator(":scope > summary")).toHaveAccessibleName("Group by: Priority");
  await expect(boardOf(page, "priority").getByRole("link", { name: subject })).toBeVisible();

  // Back to Status: the address drops the grouping again.
  await choose(groupBy(page), groupBy(page).getByRole("link", { name: "Status", exact: true }));
  await expect(boardOf(page, "status").getByRole("link", { name: subject })).toBeVisible();
  expect(page.url()).not.toContain("by=");
  // An unknown grouping in the address is the board's own.
  await page.goto(`/requests?view=all&q=${tag}&layout=board&by=nonsense`);
  await expect(boardOf(page, "status").getByRole("link", { name: subject })).toBeVisible();
});

test("the Board, Card and Split layouts have a sort control with a direction", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const tag = tagOf("S");
  const alpha = `E2E ${tag} alpha router`;
  const zulu = `E2E ${tag} zulu router`;
  // Created in this order: newest first puts zulu before alpha.
  await newRequest(page, alpha);
  await newRequest(page, zulu);

  await page.goto(`/requests?view=all&q=${tag}&layout=board`);
  const cards = boardOf(page, "status").getByRole("link", { name: new RegExp(`^E2E ${tag} `) });
  await expect(sortMenu(page).locator(":scope > summary")).toHaveAccessibleName("Sort: Newest first");
  await expect(cards).toHaveText([zulu, alpha]);
  expect(page.url()).not.toContain("sort=");

  // No direction to choose until a field is picked.
  await expect(sortMenu(page).locator('nav[aria-label="Sort order"]')).toContainText("Pick a field above to choose the order.");
  await choose(sortMenu(page), sortMenu(page).getByRole("navigation", { name: "Sort by" }).getByRole("link", { name: "Subject", exact: true }));
  await expect(page).toHaveURL(/sort=subject/);
  // A field picked the first time sorts as the list does, the highest first.
  await expect(sortMenu(page).locator(":scope > summary")).toHaveAccessibleName("Sort: Subject, descending");
  await expect(cards).toHaveText([zulu, alpha]);
  await choose(sortMenu(page), sortMenu(page).getByRole("navigation", { name: "Sort order" }).getByRole("link", { name: "Ascending", exact: true }));
  await expect(page).toHaveURL(/dir=asc/);
  await expect(sortMenu(page).locator(":scope > summary")).toHaveAccessibleName("Sort: Subject, ascending");
  await expect(cards).toHaveText([alpha, zulu]);
  await expect(sortMenu(page).locator('nav[aria-label="Sort order"] a[aria-current="true"]')).toHaveText("Ascending");
  await expect(sortMenu(page).locator('nav[aria-label="Sort by"] a[aria-current="true"]')).toHaveText("Subject");
  await choose(sortMenu(page), sortMenu(page).getByRole("navigation", { name: "Sort order" }).getByRole("link", { name: "Descending", exact: true }));
  await expect(sortMenu(page).locator(":scope > summary")).toHaveAccessibleName("Sort: Subject, descending");
  await expect(cards).toHaveText([zulu, alpha]);
  // The board pages nothing, so it offers no page size.
  await expect(sortMenu(page).locator('nav[aria-label="Records per page"]')).toHaveCount(0);

  // Card and Split carry the same control, with the sort chosen and the page size.
  for (const layout of ["Card", "Split"]) {
    await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: layout }).click();
    await expect(page).toHaveURL(new RegExp(`layout=${layout.toLowerCase()}`));
    await expect(sortMenu(page).locator(":scope > summary")).toHaveAccessibleName("Sort: Subject, descending");
    const sizes = sortMenu(page).locator('nav[aria-label="Records per page"]');
    await expect(sizes.locator("a")).toHaveText(["10", "25", "50", "75", "100"]);
    // Each layout in turn takes the page size the other did not have yet.
    const size = layout === "Card" ? "10" : "50";
    await choose(sortMenu(page), sizes.getByRole("link", { name: size, exact: true }));
    await expect(page).toHaveURL(new RegExp(`size=${size}`));
    await expect(sizes.locator('a[aria-current="true"]')).toHaveText(size);
    await expect(page.getByRole("main").getByText(alpha).first()).toBeVisible();
  }

  // The list's own order again: nothing of the sort is left in the address.
  await choose(sortMenu(page), sortMenu(page).getByRole("navigation", { name: "Sort by" }).getByRole("link", { name: "Newest first", exact: true }));
  await expect(sortMenu(page).locator(":scope > summary")).toHaveAccessibleName("Sort: Newest first");
  expect(page.url()).not.toContain("sort=");
  // The list layout sorts by its column heads and has no such control.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List" }).click();
  await expect(page.getByRole("link", { name: alpha })).toBeVisible();
  await expect(sortMenu(page)).toHaveCount(0);
  await expect(groupBy(page)).toHaveCount(0);
});

test("the board's columns are pinned and ordered per person, and reset", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const tag = tagOf("C");
  await newRequest(page, `E2E ${tag} dock`);
  await page.goto(`/requests?view=all&q=${tag}&layout=board`);
  await holdStill(page);
  const columns = page.locator("section[data-column]");
  const names = async () => (await columns.evaluateAll((all) => all.map((s) => s.getAttribute("aria-label") ?? ""))).map((n) => n.replace(/: \d+ requests$/, ""));
  const panel = columnsMenu(page);

  // Whatever an earlier run left behind: the standard columns first.
  await openDetails(panel);
  await panel.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Columns reset.");
  const standard = await names();
  expect(standard.length).toBeGreaterThan(2);
  const [first, last] = [standard[0], standard[standard.length - 1]];

  try {
    // The last column moved to the top with the keyboard, and the first one pinned.
    await openDetails(panel);
    await expect(panel.getByText(`Manage columns: Status`)).toBeVisible();
    const handle = panel.getByRole("button", { name: `Move ${last}`, exact: true });
    await handle.focus();
    for (let i = 1; i < standard.length; i++) await handle.press("ArrowUp");
    await expect(panel.locator("tbody tr").first()).toContainText(last);
    await panel.getByRole("checkbox", { name: `Pin ${first}`, exact: true }).check();
    await panel.getByRole("button", { name: "Save", exact: true }).click();
    await expect(panel.getByRole("status")).toHaveText("Columns saved.");

    // Pinned first (and marked in words), then the person's order.
    await expect.poll(names).toEqual([first, last, ...standard.slice(1, -1)]);
    await expect(columns.first().getByText("Pinned", { exact: true })).toHaveCount(1);
    await expect(columns.first()).toHaveCSS("position", "sticky");
    await expect(columns.nth(1).getByText("Pinned", { exact: true })).toHaveCount(0);

    // Kept for the person: there again after a reload, and only for this grouping.
    await page.reload();
    await expect.poll(names).toEqual([first, last, ...standard.slice(1, -1)]);
    await openDetails(panel);
    await expect(panel.getByRole("checkbox", { name: `Pin ${first}`, exact: true })).toBeChecked();
    await page.goto(`/requests?view=all&q=${tag}&layout=board&by=priority`);
    await expect(page.locator("section[data-column]").first()).toBeVisible();
    await expect(page.locator("section[data-column]").getByText("Pinned", { exact: true })).toHaveCount(0);
    await page.goto(`/requests?view=all&q=${tag}&layout=board`);
  } finally {
    // Reset: the standard columns again (also for the tests that follow).
    await page.goto(`/requests?view=all&q=${tag}&layout=board`);
    await openDetails(panel);
    await panel.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(panel.getByRole("status")).toHaveText("Columns reset.");
  }
  await expect.poll(names).toEqual(standard);
  await expect(columns.getByText("Pinned", { exact: true })).toHaveCount(0);
});

test("a status move on the board asks for what the status needs", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const tag = tagOf("M");
  const subject = `E2E ${tag} plotter`;
  const number = await newRequest(page, subject);
  await page.goto(`/requests?view=all&q=${tag}&layout=board`);
  await holdStill(page);
  const board = boardOf(page, "status");
  const move = page.getByRole("combobox", { name: new RegExp(`^Move .*${number} to$`) });
  const button = page.getByRole("button", { name: "Move", exact: true }).first();
  const from = await columnOf(board, page, subject);

  // A status that completes the request opens the dialog first; nothing is saved yet.
  await move.selectOption({ label: "Closed" });
  await button.click();
  const dialog = page.getByRole("dialog", { name: new RegExp(`^Move .*${number} to Closed$`) });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Closure info")).toBeVisible();
  await expect(dialog.getByLabel("Closure code")).toBeVisible();
  await expect(dialog.getByLabel("Closure comments")).toBeVisible();
  await expect(dialog.getByLabel("First Call Resolution (FCR)")).toBeVisible();

  // Cancel (the Escape key does the same): the card stays, and its choice is empty again.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(move).toHaveValue("");
  expect(await columnOf(board, page, subject)).toBe(from);
  await move.selectOption({ label: "Closed" });
  await button.click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  expect(await columnOf(board, page, subject)).toBe(from);

  // Filled in and sent: the request is closed with what was given.
  await holdStill(page);
  await move.selectOption({ label: "Closed" });
  await button.click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/^Resolution/).fill("Replaced the plotter belt.");
  const code = dialog.getByLabel("Closure code");
  if ((await code.locator("option").count()) > 1) await code.selectOption({ index: 1 });
  await dialog.getByLabel("Closure comments").fill("Tested with a full sheet.");
  const accepted = dialog.getByLabel("The requester accepted the fix");
  if (await accepted.count()) await accepted.check();
  await dialog.getByRole("button", { name: "Update", exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("region", { name: /^Closed: \d+ requests$/ }).getByRole("link", { name: subject })).toBeVisible({ timeout: 15_000 });
  await page.goto(`/requests/${number}?tab=details`);
  await expect(page.getByRole("main").getByText("Replaced the plotter belt.").first()).toBeVisible();

  // A status that asks for nothing is moved to at once, as before (Phase 13 covers On Hold).
  const second = `E2E ${tag} scanner`;
  const other = await newRequest(page, second);
  await page.goto(`/requests?view=all&q=${tag}%20scanner&layout=board`);
  await page.getByRole("combobox", { name: new RegExp(`^Move .*${other} to$`) }).selectOption({ label: "In Progress" });
  await page.getByRole("button", { name: "Move", exact: true }).first().click();
  await expect(page.getByRole("region", { name: /^In Progress: \d+ requests$/ }).getByRole("link", { name: second })).toBeVisible({ timeout: 15_000 });
});

test("the note icon of a problem, change and release row tells a record with notes from one without", async ({ page }) => {
  test.setTimeout(300_000);
  await asAdmin(page);
  for (const kind of ["problem", "change", "release"] as const) {
    const tag = tagOf(kind[0].toUpperCase());
    const noted = `E2E ${tag} with a note`;
    const bare = `E2E ${tag} without one`;
    const notedUrl = await newRecord(page, kind, noted);
    await newRecord(page, kind, bare);
    const list = `/${kind}s?view=all&q=${tag}`;
    const icon = (title: string) => page.getByRole("row").filter({ hasText: title }).getByRole("link", { name: /^Notes of / });

    // No notes yet: the plain icon on both, named without a number.
    await page.goto(list);
    for (const title of [noted, bare]) {
      await expect(icon(title)).toHaveAttribute("data-notes", "0");
      await expect(icon(title)).toHaveAccessibleName(/^Notes of \S+$/);
    }

    // A note added on the record's own page.
    await page.goto(notedUrl);
    await openActions(page);
    await page.locator('details[data-menu="actions"] > div').getByRole("link", { name: "Add note", exact: true }).click();
    await page.locator("#conv-note").fill("Seen on two floors.");
    await page.getByRole("button", { name: "Save note" }).click();
    await expect(page.getByText("Seen on two floors.").first()).toBeVisible({ timeout: 15_000 });

    // Now that row's icon says so, in its name and its title, and the other row's does not.
    await page.goto(list);
    await expect(icon(noted)).toHaveAttribute("data-notes", "1");
    await expect(icon(noted)).toHaveAccessibleName(/^Notes of \S+ \(1\)$/);
    await expect(icon(noted)).toHaveAttribute("title", "Notes (1)");
    await expect(icon(bare)).toHaveAttribute("data-notes", "0");
    await expect(icon(bare)).toHaveAttribute("title", "Notes");
    // It still opens the record's notes.
    await icon(noted).click();
    await expect(page.getByText("Seen on two floors.").first()).toBeVisible({ timeout: 15_000 });
  }
});

test("a board column's See all address narrows the problem and change lists to that column, with a way back", async ({ page }) => {
  test.setTimeout(240_000);
  await asAdmin(page);

  // Problems: a new one is Open.
  const ptag = tagOf("F");
  const problem = `E2E ${ptag} VPN drops`;
  await newRecord(page, "problem", problem);
  await page.goto(`/problems?view=all&q=${ptag}&status=OPEN`);
  const note = page.getByRole("status").filter({ hasText: "Showing only" });
  await expect(note).toHaveText(/Showing only the problems with the status Open\.\s*Show the whole view/);
  await expect(page.getByRole("link", { name: problem })).toBeVisible();
  // Another column's address: the same view without this problem.
  await page.goto(`/problems?view=all&q=${ptag}&status=CLOSED`);
  await expect(note).toContainText("the problems with the status Closed");
  await expect(page.getByRole("link", { name: problem })).toHaveCount(0);
  await expect(page.getByText("No problems here.")).toBeVisible();
  // The way back keeps the view and the search, and drops the status.
  await note.getByRole("link", { name: "Show the whole view" }).click();
  await expect(page.getByRole("link", { name: problem })).toBeVisible();
  expect(page.url()).not.toContain("status=");
  expect(page.url()).toContain(`q=${ptag}`);
  await expect(note).toHaveCount(0);
  // A status no problem can have narrows nothing and says nothing.
  await page.goto(`/problems?view=all&q=${ptag}&status=NONSENSE`);
  await expect(page.getByRole("link", { name: problem })).toBeVisible();
  await expect(note).toHaveCount(0);
  // The board shows every column, whatever the address says.
  await page.goto(`/problems?view=all&q=${ptag}&status=CLOSED&layout=board`);
  await expect(page.getByRole("group", { name: "Problems by status" }).getByRole("link", { name: problem })).toBeVisible();
  await expect(note).toHaveCount(0);

  // Changes: the stage the board shows the new change in.
  const STAGES: Record<string, string> = { Submission: "submission", Planning: "planning", "CAB evaluation": "cab", Implementation: "implementation", UAT: "uat", Release: "release", Review: "review", Close: "close" };
  const ctag = tagOf("H");
  const change = `E2E ${ctag} rotate keys`;
  await newRecord(page, "change", change);
  await page.goto(`/changes?view=all&q=${ctag}&layout=board`);
  const stage = await columnOf(page.getByRole("group", { name: "Changes by stage" }), page, change);
  expect(Object.keys(STAGES)).toContain(stage);
  await page.goto(`/changes?view=all&q=${ctag}&stage=${STAGES[stage]}`);
  await expect(note).toContainText(`Showing only the changes in the stage ${stage}.`);
  await expect(page.getByRole("link", { name: change })).toBeVisible();
  const another = Object.keys(STAGES).find((s) => s !== stage)!;
  await page.goto(`/changes?view=all&q=${ctag}&stage=${STAGES[another]}`);
  await expect(note).toContainText(`the changes in the stage ${another}`);
  await expect(page.getByRole("link", { name: change })).toHaveCount(0);
  await note.getByRole("link", { name: "Show the whole view" }).click();
  await expect(page.getByRole("link", { name: change })).toBeVisible();
  expect(page.url()).not.toContain("stage=");
});

test("the Board and Card layouts show a new request by themselves", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  for (const layout of ["board", "card"]) {
    const tag = tagOf(layout === "board" ? "B" : "K");
    const subject = `E2E ${tag} label printer`;
    await page.goto(`/requests?view=all&q=${tag}&layout=${layout}`);
    await expect(page.getByRole("main").getByText(subject)).toHaveCount(0);

    const other = await page.context().newPage();
    await newRequest(other, subject);
    await other.close();

    // No reload here: the page asks every ten seconds.
    await expect(page.getByRole("main").getByText(subject).first()).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(new RegExp(`layout=${layout}`));
  }
});
