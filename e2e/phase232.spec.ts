// Phase 232: the reference's Row Color Settings on the problem and release lists: a person colours
// problems by status and releases by stage, on the columns they pick, in the List view and, by its
// own switch, the Template view. The colours are put back first and last.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const menu = (page: Page) => page.locator('details[data-menu="row-colours"]');
const bg = (cell: ReturnType<Page["locator"]>) => cell.evaluate((el) => getComputedStyle(el).backgroundColor);

async function openEditor(page: Page) {
  await expect(async () => {
    await openDetails(menu(page));
    await page.getByRole("button", { name: "Edit row colours" }).click({ timeout: 2_000 });
    await expect(page.getByRole("dialog", { name: "Row colours" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return page.getByRole("dialog", { name: "Row colours" });
}

async function resetColours(page: Page, path: string) {
  await page.goto(path);
  const dialog = await openEditor(page);
  await dialog.getByRole("button", { name: "Reset" }).click();
  await expect(dialog.getByText("Row colours reset.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
}

/** Colours the list's rows by `field`, `value` in `colour`, on the `column` column only. */
async function colourBy(page: Page, field: string, fields: string[], value: string, colour: string, column: string) {
  const dialog = await openEditor(page);
  const by = dialog.getByRole("combobox", { name: "Row colour based on" });
  for (const f of fields) await expect(by.locator("option", { hasText: f })).toHaveCount(1);
  await by.selectOption({ label: field });
  await dialog.getByRole("button", { name: "Add colour" }).click();
  await dialog.getByRole("combobox", { name: "Value 1" }).selectOption({ label: value });
  await dialog.getByLabel("Colour for value 1").fill(colour);
  await dialog.getByRole("checkbox", { name: column, exact: true }).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Row colours saved.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
}

test("problems are coloured by status and releases by stage, in the views the person chooses", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const run = Date.now().toString(36).slice(-5);

  // Problems: Open in red on the Status column of the List view.
  await resetColours(page, "/problems?layout=table");
  const problem = `E2E P232 ${run} Disk alerts`;
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill(problem);
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: problem })).toBeVisible({ timeout: 30_000 });
  const problems = `/problems?view=all&q=${encodeURIComponent(problem)}`;
  await page.goto(`${problems}&layout=table`);
  const prow = page.locator("tbody tr").filter({ has: page.getByRole("link", { name: problem }) });
  await expect(prow).toHaveCount(1, { timeout: 30_000 });
  await colourBy(page, "Status", ["Status", "Priority", "Category"], "Open", "#f02a2a", "Status");
  await expect(prow).toHaveAttribute("data-colour", "#f02a2a", { timeout: 15_000 });
  expect(await bg(prow.locator("td").filter({ hasText: /^Open$/ }))).toBe("rgb(240, 42, 42)");
  expect(await bg(prow.locator("td").filter({ has: page.getByRole("link", { name: problem }) }).last())).not.toBe("rgb(240, 42, 42)");
  // The Template view only once its own switch is on.
  await page.goto(problems);
  const pcard = page.locator("tbody tr").filter({ hasText: problem });
  await expect(pcard).not.toHaveAttribute("data-colour");
  await openDetails(menu(page));
  await menu(page).getByRole("switch", { name: "Row colours in Template View" }).click();
  await expect(pcard).toHaveAttribute("data-colour", "#f02a2a", { timeout: 15_000 });
  await resetColours(page, problems);
  await expect(pcard).not.toHaveAttribute("data-colour");

  // Releases: Submission in blue on the Title column.
  await resetColours(page, "/releases?layout=table");
  const release = `E2E P232 ${run} Patch`;
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(release);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: release })).toBeVisible({ timeout: 30_000 });
  const releases = `/releases?view=all&q=${encodeURIComponent(release)}&layout=table`;
  await page.goto(releases);
  const rrow = page.locator("tbody tr").filter({ has: page.getByRole("link", { name: release }) });
  await expect(rrow).toHaveCount(1, { timeout: 30_000 });
  await colourBy(page, "Stage", ["Stage", "Type", "Priority", "Impact", "Template", "Risk"], "Submission", "#2f80ed", "Title");
  await expect(rrow).toHaveAttribute("data-colour", "#2f80ed", { timeout: 15_000 });
  expect(await bg(rrow.locator("td").filter({ has: page.getByRole("link", { name: release }) }).last())).toBe("rgb(47, 128, 237)");
  await resetColours(page, releases);
  await expect(rrow).not.toHaveAttribute("data-colour");
});
