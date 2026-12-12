// Phase 356: the portal's request list has the console's list controls. A requester sorts by a
// column's head (again: the other way), picks the columns and their order, the rows per page and
// the density; the sort and rows per page stay in the address across paging, search and views,
// and the columns and density are kept for the person.
import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_REQUESTER_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

/** Runs the p356 database task and returns what it printed after "P356 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p356", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P356 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);
/** The list itself (the column chooser's panel holds a small table of its own). */
const table = (page: Page) => page.locator("table:not(details table)");
const head = (page: Page, name: string) => table(page).getByRole("columnheader", { name, exact: true });
const heads = (page: Page) => table(page).getByRole("columnheader");
const rows = (page: Page) => table(page).locator("tbody tr");
/** Folds a panel that stays open after its form saved, so it is not over the list. */
const close = async (details: Locator) => {
  if (await details.evaluate((d) => (d as HTMLDetailsElement).open)) await details.locator(":scope > summary").click();
};
const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);

test("a requester sorts, pages, picks columns and density on their request list", async ({ page }) => {
  test.setTimeout(240_000);
  const r = task<{ tag: string; subjects: string[]; technician: string }>("make");
  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    task("off");
    await page.goto(`/portal/requests?q=${encodeURIComponent(`P356 ${r.tag}`)}`);
    await expect(page.getByRole("heading", { level: 1, name: "My open requests" })).toBeVisible();
    await expect(rows(page)).toHaveCount(12);
    // The list as it was: its own order (last activity), and no head marked as the sort.
    await expect(head(page, "Technician")).toBeVisible();
    await expect(head(page, "Requester")).toHaveCount(0);
    await expect(page.locator("th[aria-sort]")).toHaveCount(0);

    // A click on a head sorts by it; a second click turns it over.
    await head(page, "Subject").getByRole("link").click();
    await expect(page).toHaveURL(/sort=subject&dir=asc/);
    await expect(head(page, "Subject")).toHaveAttribute("aria-sort", "ascending");
    await expect(page.locator("th[aria-sort]")).toHaveCount(1);
    await expect(rows(page).first()).toContainText(r.subjects[0]);
    await expect(rows(page).last()).toContainText(r.subjects[11]);
    await head(page, "Subject").getByRole("link").click();
    await expect(page).toHaveURL(/sort=subject&dir=desc/);
    await expect(head(page, "Subject")).toHaveAttribute("aria-sort", "descending");
    await expect(rows(page).first()).toContainText(r.subjects[11]);
    // By a name: the one request with a technician first, the unassigned after it.
    await head(page, "Technician").getByRole("link").click();
    await expect(page).toHaveURL(/sort=technician&dir=asc/);
    await expect(head(page, "Technician")).toHaveAttribute("aria-sort", "ascending");
    await expect(head(page, "Subject")).not.toHaveAttribute("aria-sort");
    await expect(rows(page).first()).toContainText(r.subjects[1]);
    await expect(rows(page).first()).toContainText(r.technician);
    // The search is still on.
    expect(param(page, "q")).toBe(`P356 ${r.tag}`);
    await expect(rows(page)).toHaveCount(12);

    // Table settings: the same sorts, and the rows per page.
    await openDetails(menu(page, "table-settings"));
    const settings = menu(page, "table-settings");
    await expect(settings.getByLabel("Records per page").locator("option")).toHaveText(["10", "20", "25", "50", "75", "100"]);
    await expect(settings.getByLabel("Records per page")).toHaveValue("20");
    await expect(settings.getByLabel("Refresh frequency")).toHaveCount(0);
    await settings.getByLabel("Sort by column").selectOption({ label: "Subject" });
    await settings.getByLabel("Order").selectOption({ label: "Ascending" });
    await settings.getByLabel("Records per page").selectOption("10");
    await settings.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/size=10/);
    await expect(rows(page)).toHaveCount(10);
    await expect(page.getByText("1 - 10 of 12")).toBeVisible();
    await expect(rows(page).first()).toContainText(r.subjects[0]);

    // Paging keeps the sort, the rows per page and the search.
    await page.getByRole("link", { name: "Next page" }).click();
    await expect(page.getByText("11 - 12 of 12")).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toContainText(r.subjects[10]);
    expect([param(page, "sort"), param(page, "dir"), param(page, "size"), param(page, "page")]).toEqual(["subject", "asc", "10", "2"]);
    await expect(head(page, "Subject")).toHaveAttribute("aria-sort", "ascending");

    // So does a new search, and so does another view.
    const search = page.getByRole("searchbox", { name: "Search my requests" });
    await search.fill(`P356 ${r.tag} 0`);
    await search.press("Enter");
    await expect(rows(page)).toHaveCount(9);
    expect([param(page, "sort"), param(page, "dir"), param(page, "size"), param(page, "page")]).toEqual(["subject", "asc", "10", null]);
    await expect(rows(page).first()).toContainText(r.subjects[0]);
    await openDetails(menu(page, "views"));
    await menu(page, "views").getByRole("link", { name: "My closed requests" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "My closed requests" })).toBeVisible();
    expect([param(page, "tab"), param(page, "sort"), param(page, "dir"), param(page, "size")]).toEqual(["closed", "subject", "asc", "10"]);

    // A sort that is not one of the list's is no sort: the list's own order, nothing more to see.
    await page.goto(`/portal/requests?q=${encodeURIComponent(`P356 ${r.tag}`)}&sort=description&dir=asc&size=5000`);
    await expect(rows(page)).toHaveCount(12);
    await expect(page.locator("th[aria-sort]")).toHaveCount(0);
    await expect(page.getByText("1 - 12 of 12")).toBeVisible();

    // The columns: ID and Subject always, the rest the person's own choice and order.
    await openDetails(menu(page, "columns"));
    const columns = menu(page, "columns");
    await expect(columns.getByText("ID and Subject are always shown.")).toBeVisible();
    await expect(columns.getByRole("checkbox", { name: "Subject", exact: true })).toHaveCount(0);
    await expect(columns.getByRole("checkbox", { name: "Technician", exact: true })).toBeChecked();
    await expect(columns.getByRole("checkbox", { name: "Requester", exact: true })).not.toBeChecked();
    await expect(async () => {
      await openDetails(columns);
      await columns.getByRole("checkbox", { name: "Technician", exact: true }).uncheck({ timeout: 2_000 });
      await columns.getByRole("checkbox", { name: "Last updated", exact: true }).check({ timeout: 2_000 });
      await columns.getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
      await expect(head(page, "Last updated")).toBeVisible({ timeout: 5_000 });
      await expect(head(page, "Technician")).toHaveCount(0, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    await close(columns);
    await expect(heads(page)).toHaveText(["ID", "Subject", "Status", "Created", "Last updated"]);
    // Without a sort the list is by the last activity, newest first: its head says so once it shows.
    await expect(head(page, "Last updated")).toHaveAttribute("aria-sort", "descending");
    await head(page, "Last updated").getByRole("link").click();
    await expect(page).toHaveURL(/sort=lastActivityAt&dir=asc/);
    await expect(head(page, "Last updated")).toHaveAttribute("aria-sort", "ascending");

    // Their order: Last updated moved up one with the arrow key on its handle.
    await expect(async () => {
      await openDetails(columns);
      await columns.getByRole("button", { name: "Move Last updated" }).press("ArrowUp", { timeout: 2_000 });
      await columns.getByRole("button", { name: "Show columns" }).click({ timeout: 2_000 });
      await expect(heads(page)).toHaveText(["ID", "Subject", "Status", "Last updated", "Created"], { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });

    // Kept for the person: there on a fresh visit, in every view.
    await page.goto("/portal/requests?tab=closed");
    await expect(heads(page)).toHaveText(["ID", "Subject", "Status", "Last updated", "Created"]);

    // Density: compact rows, kept across a reload; then back.
    await page.goto(`/portal/requests?q=${encodeURIComponent(`P356 ${r.tag}`)}`);
    await expect(table(page)).not.toHaveAttribute("data-density");
    await expect(async () => {
      await openDetails(menu(page, "table-settings"));
      await menu(page, "table-settings").getByLabel("Display density").selectOption({ label: "Compact" }, { timeout: 2_000 });
      await menu(page, "table-settings").getByRole("button", { name: "Save density" }).click({ timeout: 2_000 });
      await expect(table(page)).toHaveAttribute("data-density", "compact", { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    await close(menu(page, "table-settings"));
    await page.reload();
    await expect(table(page)).toHaveAttribute("data-density", "compact");
    await expect(rows(page)).toHaveCount(12);

    // On a phone the two panels open inside the screen, and the heads still sort.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`/portal/requests?q=${encodeURIComponent(`P356 ${r.tag}`)}`);
    for (const name of ["columns", "table-settings"]) {
      await openDetails(menu(page, name));
      const box = (await menu(page, name).locator(":scope > div").boundingBox())!;
      expect(box.x, `${name} panel left edge`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${name} panel right edge`).toBeLessThanOrEqual(390);
      await menu(page, name).locator(":scope > summary").click();
    }
    await head(page, "Subject").getByRole("link").click();
    await expect(page).toHaveURL(/sort=subject&dir=asc/);
    await expect(rows(page).first()).toContainText(r.subjects[0]);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Reset: the list as it was.
    await page.goto(`/portal/requests?q=${encodeURIComponent(`P356 ${r.tag}`)}`);
    await expect(async () => {
      await openDetails(columns);
      await columns.getByRole("button", { name: "Reset" }).click({ timeout: 2_000 });
      await expect(heads(page)).toHaveText(["ID", "Subject", "Technician", "Status", "Created"], { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
  } finally {
    task("off");
  }
});
