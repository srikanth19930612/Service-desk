// Phase 407: the CMDB list. The ticked CIs get another state or CI type in one go; "Mark as CIs"
// adds a CI for each ticked asset (and the asset list's bulk menu does the same); a type's row in
// the tree opens its own CIs and those of the types under it, and the tree unfolds and folds whole;
// each type has an icon; the list has a column chooser and Table settings, views, a site and an
// owner filter, and a menu on each row. A technician, who may not delete CIs, is offered no Delete.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { holdStill, openDetails, pickAndWait, signIn } from "./helpers";

// Names of their own each run: a retry never meets the first attempt's records.
const run = Date.now().toString(36).slice(-6);
const tag = `E2E P407 ${run}`;
const search = encodeURIComponent(tag);

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
/** The desktop copy of the tree (the phone's fold-out copy comes first in the page). */
const tree = (page: Page) => page.getByRole("navigation", { name: "CI types" });

/** Presses "Expand all" until the sub-types show: a press before the page is ready does nothing. */
async function expandAll(page: Page) {
  await expect(async () => {
    await tree(page).getByRole("button", { name: "Expand all" }).last().click();
    await expect(tree(page).getByRole("link", { name: /^Server CI/ }).last()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

async function asAdmin(page: Page) {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  // Nothing redraws a page under a step.
  await holdStill(page);
}

async function newCi(page: Page, name: string, options: { type?: string; owner?: string; description?: string } = {}) {
  await page.goto("/cmdb/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("CI type").selectOption({ label: options.type ?? "Application" });
  if (options.owner) {
    await page.getByRole("combobox", { name: "Owner" }).fill(options.owner);
    await page.getByRole("option", { name: new RegExp(options.owner) }).getByRole("button").click();
  }
  if (options.description) await page.getByLabel("Description").fill(options.description);
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  return new URL(page.url()).pathname;
}

async function newAsset(page: Page, name: string) {
  await page.goto("/assets/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
}

test("the ticked CIs get another state and another CI type in one go", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const one = `${tag} bulk relay`;
  const two = `${tag} bulk spool`;
  await newCi(page, one);
  await newCi(page, two);
  await page.goto(`/cmdb?q=${encodeURIComponent(`${tag} bulk`)}`);
  await expect(row(page, one)).toContainText("Operational");

  // Nothing ticked: the list says so and changes nothing.
  await openDetails(menu(page, "ci-bulk-state"));
  await menu(page, "ci-bulk-state").getByLabel("New state").selectOption({ label: "Maintenance" });
  await menu(page, "ci-bulk-state").getByRole("button", { name: "Change the state" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Select at least one CI." })).toBeVisible();
  await expect(row(page, one)).toContainText("Operational");
  await menu(page, "ci-bulk-state").locator(":scope > summary").click();

  // Both ticked: both change, and the ticks and the menu are put away.
  await page.getByRole("checkbox", { name: "Select all CIs" }).check();
  await expect(page.getByRole("checkbox", { name: `Select ${one}` })).toBeChecked();
  await openDetails(menu(page, "ci-bulk-state"));
  await menu(page, "ci-bulk-state").getByLabel("New state").selectOption({ label: "Maintenance" });
  await menu(page, "ci-bulk-state").getByRole("button", { name: "Change the state" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 CIs now have the state Maintenance." })).toBeVisible();
  await expect(row(page, one)).toContainText("Maintenance");
  await expect(row(page, two)).toContainText("Maintenance");
  await expect(page.getByRole("checkbox", { name: `Select ${one}` })).not.toBeChecked();

  // One ticked: only it gets the other type.
  await page.getByRole("checkbox", { name: `Select ${two}` }).check();
  await openDetails(menu(page, "ci-bulk-type"));
  await menu(page, "ci-bulk-type").getByLabel("New CI type").selectOption({ label: "Database CI" });
  await menu(page, "ci-bulk-type").getByRole("button", { name: "Change the CI type" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 CI now has the CI type Database CI." })).toBeVisible();
  await expect(row(page, two)).toContainText("Database CI");
  await expect(row(page, one)).toContainText("Application");

  // The change is in the CI's history, as a save writes it.
  await row(page, two).getByRole("link", { name: two }).click();
  await expect(page.getByRole("heading", { level: 1, name: two })).toBeVisible();
  await expect(page.getByText("Database CI").first()).toBeVisible();
});

test("Mark as CIs adds the ticked assets to the CMDB, from the CMDB list and from the asset list", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const first = `${tag} mark laptop one`;
  const second = `${tag} mark laptop two`;
  await newAsset(page, first);
  await newAsset(page, second);

  await page.goto("/cmdb");
  await page.getByRole("link", { name: "Mark as CIs", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Mark as CIs" })).toBeVisible();
  await page.goto(`/cmdb/mark-as-cis?q=${encodeURIComponent(`${tag} mark`)}`);
  await expect(row(page, first)).toBeVisible();
  await expect(row(page, second)).toBeVisible();

  // No CI type chosen: refused, nothing added.
  await row(page, first).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Mark as CIs", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose an active CI type." })).toBeVisible();

  await page.getByLabel("CI type", { exact: true }).selectOption({ label: "Server CI" });
  await expect(row(page, first).getByRole("checkbox")).toBeChecked();
  await page.getByRole("button", { name: "Mark as CIs", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 added to the CMDB." })).toBeVisible();
  // It has a CI now, so it left the page; the other waits.
  await expect(row(page, first)).toHaveCount(0);
  await expect(row(page, second)).toBeVisible();

  // The asset list's bulk menu does the same for the other one.
  await page.goto(`/assets?q=${encodeURIComponent(`${tag} mark`)}`);
  await row(page, second).getByRole("checkbox").check();
  await openDetails(menu(page, "bulk"));
  await menu(page, "bulk").locator('select[name="op"]').selectOption({ label: "Add to the CMDB" });
  await menu(page, "bulk").getByLabel("CI type (for the CMDB)").selectOption({ label: "Database CI" });
  await page.getByRole("button", { name: "Apply to selected" }).click();
  await expect(page.getByText("1 added to the CMDB.")).toBeVisible();

  // Both are CIs of the chosen types, each standing for its asset, and neither is offered again.
  await page.goto(`/cmdb?q=${encodeURIComponent(`${tag} mark`)}`);
  await expect(row(page, first)).toContainText("Server CI");
  await expect(row(page, second)).toContainText("Database CI");
  await expect(row(page, first).getByRole("link", { name: /^AST-/ })).toBeVisible();
  await page.goto(`/cmdb/mark-as-cis?q=${encodeURIComponent(`${tag} mark`)}`);
  await expect(page.getByText("No asset matches.")).toBeVisible();
});

test("a type opens with the types under it, the tree unfolds whole, and each type has its icon", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const server = `${tag} sub server`;
  await newCi(page, server, { type: "Server CI" });

  await page.goto("/cmdb");
  const nav = tree(page);
  const serverRow = nav.getByRole("link", { name: /^Server CI/ }).last();
  const infraRow = nav.getByRole("link", { name: /^Infrastructure/ }).last();
  // With no type open the branches start folded: a sub-type's row is out of sight.
  await expect(infraRow).toBeVisible();
  await expect(serverRow).toBeHidden();
  // Expand all shows every type; Collapse all folds them again; the buttons are a named group.
  await expect(nav.getByRole("group", { name: "CI types: expand or collapse" }).last()).toBeVisible();
  await expandAll(page);
  await expect(nav.getByRole("link", { name: /^Business service/ }).last()).toBeVisible();
  await nav.getByRole("button", { name: "Collapse all" }).last().click();
  await expect(serverRow).toBeHidden();
  await expect(infraRow).toBeVisible();
  await expandAll(page);

  // The icon follows the type's name.
  await expect(serverRow.locator('svg[data-icon="server"]')).toHaveCount(1);
  await expect(nav.getByRole("link", { name: /^Database CI/ }).last().locator('svg[data-icon="database"]')).toHaveCount(1);
  await expect(infraRow.locator('svg[data-icon="layers"]')).toHaveCount(1);

  // The parent's row counts its sub-types' CIs too.
  const countOf = async (link: typeof serverRow) => Number((await link.textContent())!.match(/(\d+)\s*$/)![1]);
  expect(await countOf(infraRow)).toBeGreaterThanOrEqual(await countOf(serverRow));
  expect(await countOf(serverRow)).toBeGreaterThanOrEqual(1);

  // Its link opens the type with everything under it.
  await infraRow.click();
  await expect(page).toHaveURL(/\/cmdb\?type=[^&]+&sub=1$/);
  const typeId = new URL(page.url()).searchParams.get("type")!;
  await expect(page.getByRole("heading", { level: 1, name: "Infrastructure" })).toBeVisible();
  await page.goto(`/cmdb?type=${typeId}&sub=1&q=${search}`);
  await expect(page.getByRole("link", { name: server })).toBeVisible();

  // The type alone (as the dashboard links it): the list says so and offers the rest.
  await page.goto(`/cmdb?type=${typeId}&q=${search}`);
  await expect(page.getByRole("link", { name: server })).toHaveCount(0);
  const chip = page.getByRole("link", { name: "Clear the exact type filter" });
  await expect(chip).toContainText("Only Infrastructure, without its sub-types");
  await chip.click();
  await expect(page).toHaveURL(/sub=1/);
  await expect(page).toHaveURL(/q=E2E/);
  await expect(page.getByRole("link", { name: server })).toBeVisible();

  // A type with nothing under it has no such value in its address.
  await page.goto("/cmdb");
  await expandAll(page);
  await tree(page).getByRole("link", { name: /^Server CI/ }).last().click();
  await expect(page).toHaveURL(/\/cmdb\?type=[^&]+$/);
});

test("the list's columns are chosen, and its order and page size are set in Table settings", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const alpha = `${tag} col alpha`;
  const omega = `${tag} col omega`;
  const words = `Holds the ${run} ledger`;
  await newCi(page, alpha, { description: words });
  await newCi(page, omega);
  const here = `/cmdb?q=${encodeURIComponent(`${tag} col`)}`;
  await page.goto(here);
  // The column menu has a table of its own.
  const head = page.locator("table thead").filter({ hasText: "CI type" });

  // The standard columns, and no description.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  for (const name of ["Name", "CI type", "State", "Asset", "Owner", "Relationships"]) await expect(head).toContainText(name);
  await expect(head).not.toContainText("Description");
  await expect(page.getByText(words)).toHaveCount(0);

  await openDetails(menu(page, "columns"));
  await expect(menu(page, "columns")).toContainText("Name and the row's actions are always shown.");
  await menu(page, "columns").getByRole("checkbox", { name: "Description", exact: true }).check();
  await menu(page, "columns").getByRole("checkbox", { name: "Updated", exact: true }).check();
  await menu(page, "columns").getByRole("button", { name: "Show columns" }).click();
  await expect(head).toContainText("Description");
  await expect(head).toContainText("Updated");
  await expect(row(page, alpha)).toContainText(words);

  // Table settings: name Z to A, ten rows a page; both stay in the address with the search.
  await menu(page, "columns").locator(":scope > summary").click();
  await expect(async () => {
    await openDetails(menu(page, "table-settings"));
    await expect(page.getByLabel("Sort by column")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByLabel("Records per page")).toHaveValue("50");
  await page.getByLabel("Sort by column").selectOption({ label: "Name" });
  await page.getByLabel("Order", { exact: true }).selectOption("desc");
  await page.getByLabel("Records per page").selectOption("10");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/sort=name/);
  await expect(page).toHaveURL(/dir=desc/);
  await expect(page).toHaveURL(/size=10/);
  await expect(page).toHaveURL(/q=E2E/);
  await expect(page.locator("table tbody tr").getByRole("link", { name: new RegExp(`${tag} col`) })).toHaveText([omega, alpha]);

  // The columns go back to the standard set.
  await openDetails(menu(page, "columns"));
  await menu(page, "columns").getByRole("button", { name: "Reset" }).click();
  await expect(head).not.toContainText("Description");
});

test("a row's menu edits the CI, starts a business view on it, and deletes it without leaving the list", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const name = `${tag} row gateway`;
  const path = await newCi(page, name);
  const here = `/cmdb?q=${encodeURIComponent(`${tag} row`)}`;
  const actions = () => row(page, name).locator('details[data-menu="row-actions"]');

  await page.goto(here);
  await expect(row(page, name).getByRole("link", { name })).toBeVisible();
  await openDetails(actions());
  await actions().getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(new RegExp(`${path}/edit$`));

  await page.goto(here);
  await openDetails(actions());
  await actions().getByRole("link", { name: "New business view" }).click();
  await expect(page).toHaveURL(/\/cmdb\/business-views\/new\?ci=/);
  await expect(page.getByText(`${name} (Application)`)).toBeVisible();

  // Delete asks first, in the words the CI's own page uses; declined, nothing happens.
  await page.goto(here);
  await openDetails(actions());
  let asked = "";
  page.once("dialog", (d) => {
    asked = d.message();
    void d.dismiss();
  });
  await actions().getByRole("button", { name: `Delete ${name}` }).click();
  await expect.poll(() => asked).toBe("Delete this CI and hide its relationships?");
  await expect(row(page, name)).toHaveCount(1);

  page.once("dialog", (d) => void d.accept());
  await openDetails(actions());
  await actions().getByRole("button", { name: `Delete ${name}` }).click();
  await expect(row(page, name)).toHaveCount(0);
  // Still on the list that was open, search and all.
  await expect(page).toHaveURL(/\/cmdb\?q=/);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name })).toHaveCount(0);
});

test("the views and the owner filter narrow the list and keep the open type", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const mine = `${tag} view mine`;
  const nobodys = `${tag} view nobodys`;
  await newCi(page, mine, { owner: "E2E Admin" });
  await newCi(page, nobodys);
  const q = encodeURIComponent(`${tag} view`);

  await page.goto(`/cmdb?q=${q}`);
  await expect(page.getByRole("heading", { level: 1, name: "CMDB" })).toBeVisible();
  await expect(page.getByRole("link", { name: mine })).toBeVisible();
  await expect(page.getByRole("link", { name: nobodys })).toBeVisible();

  // The views of the list, in its title's menu.
  await openDetails(menu(page, "views"));
  const views = page.getByRole("navigation", { name: "CI views" });
  for (const name of ["All CIs", "In service", "End of life", "My CIs", "Not linked to an asset"]) await expect(views.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(views.getByRole("link", { name: "All CIs", exact: true })).toHaveAttribute("aria-current", "page");

  // My CIs: the ones the person owns or manages.
  await page.goto(`/cmdb?view=mine&q=${q}`);
  await expect(page.getByRole("heading", { level: 1, name: "My CIs" })).toBeVisible();
  await expect(page.getByRole("link", { name: mine })).toBeVisible();
  await expect(page.getByRole("link", { name: nobodys })).toHaveCount(0);

  // Not linked to an asset holds both; End of life neither.
  await page.goto(`/cmdb?view=unlinked&q=${q}`);
  await expect(page.getByRole("heading", { level: 1, name: "Not linked to an asset" })).toBeVisible();
  await expect(page.getByRole("link", { name: mine })).toBeVisible();
  await expect(page.getByRole("link", { name: nobodys })).toBeVisible();
  await page.goto(`/cmdb?state=eol&q=${q}`);
  await expect(page.getByRole("heading", { level: 1, name: "End of life" })).toBeVisible();
  await expect(page.getByText("No CIs match.")).toBeVisible();

  // The owner filter, with a chip that clears it and keeps the rest.
  await page.goto(`/cmdb?q=${q}`);
  await page.locator('summary[aria-label="Filter"]').click();
  await pickAndWait(page, page.locator("#ci-filter-owner"), "Nobody", /owner=none/);
  await expect(page.getByRole("link", { name: nobodys })).toBeVisible();
  await expect(page.getByRole("link", { name: mine })).toHaveCount(0);
  await expect(page).toHaveURL(/q=E2E/);
  const chip = page.getByRole("link", { name: "Clear the owner filter" });
  await expect(chip).toContainText("Owner: Nobody");
  await chip.click();
  await expect(page).not.toHaveURL(/owner=/);
  await expect(page.getByRole("link", { name: mine })).toBeVisible();

  // A view chosen inside a type keeps the type and its sub-types.
  await page.goto("/cmdb");
  await tree(page).getByRole("link", { name: /^Service/ }).last().click();
  await expect(page).toHaveURL(/type=[^&]+&sub=1$/);
  await openDetails(menu(page, "views"));
  await page.getByRole("navigation", { name: "CI views" }).getByRole("link", { name: "My CIs", exact: true }).click();
  await expect(page).toHaveURL(/type=[^&]+&sub=1&view=mine$/);
  await expect(page.getByRole("heading", { level: 1, name: "My CIs: Service" })).toBeVisible();
  // The plain list's address stays bare: no default is written into it.
  await openDetails(menu(page, "views"));
  await page.getByRole("navigation", { name: "CI views" }).getByRole("link", { name: "All CIs", exact: true }).click();
  await expect(page).toHaveURL(/type=[^&]+&sub=1$/);
});

test("a technician may change CIs but is offered no Delete, and a requester cannot open Mark as CIs", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const name = `${tag} scope printer`;
  await newCi(page, name);

  // The technician's role edits assets and CIs everywhere, and deletes none.
  const techContext = await browser.newContext();
  const tech = await techContext.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto(`/cmdb?q=${encodeURIComponent(`${tag} scope`)}`);
  await expect(tech.getByRole("checkbox", { name: `Select ${name}` })).toBeVisible();
  await expect(tech.locator('details[data-menu="ci-bulk-state"]')).toHaveCount(1);
  const actions = tech.getByRole("row").filter({ hasText: name }).locator('details[data-menu="row-actions"]');
  await openDetails(actions);
  await expect(actions.getByRole("link", { name: "Edit" })).toBeVisible();
  await expect(actions.getByRole("button", { name: /Delete/ })).toHaveCount(0);
  await techContext.close();

  // A requester has no right on assets: neither page is theirs.
  const reqContext = await browser.newContext();
  const requester = await reqContext.newPage();
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await requester.goto("/cmdb/mark-as-cis");
  await expect(requester.getByRole("heading", { level: 1, name: "Mark as CIs" })).toHaveCount(0);
  await expect(requester.getByRole("button", { name: "Mark as CIs" })).toHaveCount(0);
  await requester.goto("/cmdb");
  await expect(requester.getByRole("link", { name: "Mark as CIs" })).toHaveCount(0);
  await expect(requester.locator('details[data-menu="ci-bulk-state"]')).toHaveCount(0);
  await reqContext.close();

  // Still there for the administrator, who may delete it.
  await page.goto(`/cmdb?q=${encodeURIComponent(`${tag} scope`)}`);
  const own = row(page, name).locator('details[data-menu="row-actions"]');
  await openDetails(own);
  await expect(own.getByRole("button", { name: `Delete ${name}` })).toBeVisible();
});
