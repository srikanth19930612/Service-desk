// Phase 156: the Activities page as the reference's: the list's column chooser (details and their
// order), cards dragged or moved between board columns, a request's status dialog, and each
// person's column arrangement (pin, order, remove and add back). Global setup removes the
// "E2E " activities and requests; Reset puts the person's own choices back.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const shot = async (page: Page, name: string) => {
  if (process.env.P156_SHOTS) await page.screenshot({ path: `${process.env.P156_SHOTS}/p156-${name}.png`, fullPage: true });
};

/** Opens a toolbar menu unless it is open already (it stays open after its form saves). */
async function open(menu: Locator) {
  if (!(await menu.evaluate((d) => (d as HTMLDetailsElement).open))) await menu.locator("summary").click();
}

/** Goes to the board and waits until it takes drops and moves (after hydration). */
async function gotoBoard(page: Page, query: string) {
  await page.goto(`/activities?${query}`);
  await expect(page.locator('[role="group"][data-ready="true"]')).toBeVisible();
}

/** Puts this person's arrangement of one board grouping back to the standard columns. */
async function resetBoard(page: Page, group: string) {
  await gotoBoard(page, `view=all&mode=board&group=${group}`);
  const manage = page.locator('details[data-menu="manage-columns"]');
  await open(manage);
  await manage.getByRole("button", { name: "Reset" }).click();
  await expect(manage.getByText("Columns reset.")).toBeVisible();
}

async function newActivity(page: Page, title: string) {
  await page.goto("/activities/new");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create activity" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

test("the Activities list shows the details chosen, in the order chosen", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const title = `E2E P156 Label the racks ${Date.now().toString(36)}`;
  await newActivity(page, title);
  await page.goto("/activities?showing=tasks");
  // Standard details first, whatever an earlier try left.
  await page.locator('details[data-menu="columns"] summary').click();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator('details[data-menu="columns"]').getByRole("checkbox", { name: "Priority", exact: true })).toBeChecked();
  await expect(page.locator('details[data-menu="columns"]').getByRole("checkbox", { name: "Group", exact: true })).not.toBeChecked();
  await page.goto("/activities?showing=tasks");
  const row = page.getByRole("row").filter({ hasText: title });
  await expect(row).toContainText("Status : Open");
  await expect(row).toContainText("Priority : ");

  const chooser = page.locator('details[data-menu="columns"]');
  await chooser.locator("summary").click();
  await chooser.getByRole("checkbox", { name: "Owner/Technician", exact: true }).check();
  await chooser.getByRole("checkbox", { name: "Group", exact: true }).check();
  await chooser.getByRole("checkbox", { name: "Priority", exact: true }).uncheck();
  // Owner/Technician to the top: its handle, with the arrow keys.
  const handle = chooser.getByRole("button", { name: "Move Owner/Technician" });
  await handle.focus();
  for (let i = 0; i < 3; i++) await handle.press("ArrowUp");
  await shot(page, "chooser");
  await chooser.getByRole("button", { name: "Show columns" }).click();
  await expect(row).toContainText(/Owner\/Technician : .+Status : Open.*Group : -/);
  await expect(row).not.toContainText("Priority :");

  // Kept for the next visit; Reset puts the standard details back.
  await page.goto("/activities?showing=tasks");
  await expect(row).toContainText(/Owner\/Technician : .+Status : Open/);
  await page.locator('details[data-menu="columns"] summary').click();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(row).toContainText("Priority : ");
  await expect(row).not.toContainText("Owner/Technician :");
});

test("cards are dragged or moved to another status, priority or owner", async ({ page }) => {
  test.setTimeout(240_000);
  // Wide enough that Open and In Progress are both on screen: a drag that has to scroll the
  // board on the way drops back on its own column.
  await page.setViewportSize({ width: 1680, height: 900 });
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const title = `E2E P156 Swap the patch cords ${Date.now().toString(36)}`;
  // The standard columns, whatever an earlier try left.
  for (const group of ["status", "priority", "owner"]) await resetBoard(page, group);
  await newActivity(page, title);

  // All pending activities, so the card stays on the board whoever owns it.
  await gotoBoard(page, "view=all&showing=tasks&mode=board&group=status");
  const board = (by: string) => page.getByRole("group", { name: `Activities by ${by}` });
  const column = (by: string, name: string) => board(by).getByRole("region", { name: new RegExp(`^${name}: \\d+$`) });
  const card = page.getByRole("listitem").filter({ hasText: title });
  const said = page.getByRole("status");
  await expect(column("status", "Open").getByRole("listitem").filter({ hasText: title })).toBeVisible();

  // Dragged to In Progress, it moves at once and says so.
  // Near the column's top: a long column's middle can be below the window, where the drop misses.
  await card.dragTo(column("status", "In Progress"), { targetPosition: { x: 40, y: 12 } });
  await expect(said).toHaveText("Status updated to In Progress");
  await expect(column("status", "In Progress").getByRole("listitem").filter({ hasText: title })).toBeVisible();
  await shot(page, "board-status");

  // The same from the keyboard: Move to.
  await card.getByRole("combobox", { name: `Move ${title} to` }).selectOption({ label: "On Hold" });
  await expect(said).toHaveText("Status updated to On Hold");
  await expect(column("status", "On Hold").getByRole("listitem").filter({ hasText: title })).toBeVisible();

  // By priority: Unassigned first, then the priorities by name.
  await gotoBoard(page, "view=all&showing=tasks&mode=board&group=priority");
  const priorityNames = await board("priority").getByRole("region").evaluateAll((els) => els.map((e) => (e.getAttribute("aria-label") ?? "").replace(/: \d+$/, "")));
  expect(priorityNames[0]).toBe("Unassigned");
  expect(priorityNames.slice(1)).toEqual([...priorityNames.slice(1)].sort((a, b) => a.localeCompare(b)));
  const target = priorityNames[1];
  await card.getByRole("combobox", { name: `Move ${title} to` }).selectOption({ label: target });
  await expect(said).toHaveText(`Priority updated to ${target}`);
  await expect(column("priority", target).getByRole("listitem").filter({ hasText: title })).toBeVisible();

  // By owner: every technician is a column; to Unassigned and back to a person.
  await gotoBoard(page, "view=all&showing=tasks&mode=board&group=owner");
  await expect(board("owner").getByRole("region").first()).toHaveAttribute("aria-label", /^Unassigned: \d+$/);
  await card.getByRole("combobox", { name: `Move ${title} to` }).selectOption({ label: "Unassigned" });
  await expect(said).toHaveText("Owner/Technician updated to Unassigned");
  await expect(column("owner", "Unassigned").getByRole("listitem").filter({ hasText: title })).toBeVisible();

  // By module the cards stay put.
  await page.goto("/activities?view=all&showing=tasks&mode=board&group=module");
  await expect(page.getByText("cards cannot be moved across modules")).toBeVisible();
  await expect(card.getByRole("combobox")).toHaveCount(0);
  await expect(column("module", "Tasks").getByRole("listitem").filter({ hasText: title })).toBeVisible();
});

test("a request dropped on a closing status opens its dialog first", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const subject = `E2E P156 Scanner jams ${Date.now().toString(36)}`;
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  await page.getByRole("button", { name: "Pick up" }).click();
  await expect(page.getByRole("button", { name: "Pick up" })).toHaveCount(0);

  await gotoBoard(page, "showing=requests&mode=board&group=status");
  const board = page.getByRole("group", { name: "Activities by status" });
  const column = (name: string) => board.getByRole("region", { name: new RegExp(`^${name}: \\d+$`) });
  const card = board.getByRole("listitem").filter({ hasText: subject });
  await expect(column("Open").getByRole("listitem").filter({ hasText: subject })).toBeVisible();

  // Cancelled, nothing changes. (Dragging is the same move; the task test drags.)
  const moveTo = card.getByRole("combobox", { name: `Move ${subject} to` });
  await moveTo.selectOption({ label: "Closed" });
  const dialog = page.getByRole("dialog", { name: "Status - Closed" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Closure code")).toBeVisible();
  await shot(page, "dialog");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(column("Open").getByRole("listitem").filter({ hasText: subject })).toBeVisible();

  // Updated with a resolution, the request closes and leaves my pending work.
  await moveTo.selectOption({ label: "Closed" });
  await dialog.getByLabel("Resolution (when the request has none yet)").fill("Cleaned the rollers.");
  await dialog.getByLabel("Closure comments").fill("Rollers were dusty.");
  await dialog.getByRole("button", { name: "Update" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Status updated to Closed");
  await expect(card).toHaveCount(0);
});

test("each person pins, orders and removes the board's columns", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  for (const group of ["owner", "status"]) await resetBoard(page, group);
  await gotoBoard(page, "view=all&mode=board&group=status");
  const regions = page.getByRole("group", { name: "Activities by status" }).getByRole("region");
  const firstName = async () => ((await regions.first().getAttribute("aria-label")) ?? "").replace(/: \d+$/, "");
  const standardFirst = await firstName();
  expect(standardFirst).not.toBe("On Hold");

  // Pinned from the column itself, it comes first and stays in view.
  await page.getByRole("button", { name: "Pin On Hold" }).click();
  await expect(regions.first()).toHaveAttribute("aria-label", /^On Hold: \d+$/);
  await expect(page.getByRole("button", { name: "Unpin On Hold" })).toBeVisible();
  await shot(page, "pinned");

  // The Manage panel: search narrows it; unpinning there and saving puts it back.
  const manage = page.locator('details[data-menu="manage-columns"]');
  await open(manage);
  await manage.getByRole("searchbox", { name: "Search Status" }).fill("hold");
  await expect(manage.getByRole("checkbox", { name: "Pin Open" })).toBeHidden();
  await shot(page, "manage");
  // Unpinned, it keeps its place at the front (as in the reference) until the order changes.
  await manage.getByRole("checkbox", { name: "Pin On Hold" }).uncheck();
  await manage.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Pin On Hold" })).toBeVisible();
  await expect(regions.first()).toHaveAttribute("aria-label", /^On Hold: \d+$/);
  // Sort by name puts it back among the others; Reset forgets the arrangement.
  await open(manage);
  await manage.getByRole("button", { name: "Sort by name" }).click();
  await expect(regions.first()).toHaveAttribute("aria-label", new RegExp(`^${standardFirst}: \\d+$`));
  await open(manage);
  await manage.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByRole("button", { name: "Pin On Hold" })).toBeVisible();

  // Owners: one is removed from its column and added back from the panel.
  await gotoBoard(page, "view=all&mode=board&group=owner");
  const owners = page.getByRole("group", { name: "Activities by owner/technician" }).getByRole("region");
  const someone = ((await owners.nth(1).getAttribute("aria-label")) ?? "").replace(/: \d+$/, "");
  await page.getByRole("button", { name: `Remove ${someone}`, exact: true }).click();
  await expect(page.getByRole("region", { name: new RegExp(`^${someone}: \\d+$`) })).toHaveCount(0);
  const panel = page.locator('details[data-menu="manage-columns"]');
  await open(panel);
  await panel.getByRole("checkbox", { name: `Show ${someone}`, exact: true }).check();
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("region", { name: new RegExp(`^${someone}: \\d+$`) })).toBeVisible();
  // Reset leaves this person's owner board as it came.
  await open(panel);
  await panel.getByRole("button", { name: "Reset" }).click();
  await expect(owners.first()).toHaveAttribute("aria-label", /^Unassigned: \d+$/);
});
