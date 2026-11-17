// Phase 231: the reference's Row Color Settings on the request list: a person colours the rows by
// status, on the columns they pick, switches the colours off and on, and has them in the Card view
// too by its own switch. The colours are put back first and last, so other specs see plain rows.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const menu = (page: Page) => page.locator('details[data-menu="row-colours"]');

async function openEditor(page: Page) {
  await expect(async () => {
    await openDetails(menu(page));
    await page.getByRole("button", { name: "Edit row colours" }).click({ timeout: 2_000 });
    await expect(page.getByRole("dialog", { name: "Row colours" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return page.getByRole("dialog", { name: "Row colours" });
}

async function resetColours(page: Page) {
  await page.goto("/requests?view=all");
  const dialog = await openEditor(page);
  await dialog.getByRole("button", { name: "Reset" }).click();
  await expect(dialog.getByText("Row colours reset.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
}

const bg = (cell: ReturnType<Page["locator"]>) => cell.evaluate((el) => getComputedStyle(el).backgroundColor);

test("a person colours the request rows by status, on the columns and in the views they choose", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await resetColours(page);
  const subject = `E2E P231 ${Date.now().toString(36)} Coloured`;
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });

  const listUrl = `/requests?view=all&q=${encodeURIComponent(subject)}`;
  await page.goto(listUrl);
  const row = page.locator("tbody tr").filter({ has: page.getByRole("link", { name: subject }) });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await expect(row).not.toHaveAttribute("data-colour");

  // Open in red, on the Status column only, at full strength.
  const dialog = await openEditor(page);
  await expect(dialog.getByRole("combobox", { name: "Row colour based on" })).toHaveValue(/.+/);
  for (const field of ["Status", "Priority", "Category"]) await expect(dialog.getByRole("combobox", { name: "Row colour based on" }).locator("option", { hasText: field })).toHaveCount(1);
  await dialog.getByRole("button", { name: "Add colour" }).click();
  await dialog.getByRole("combobox", { name: "Value 1" }).selectOption({ label: "Open" });
  await dialog.getByLabel("Colour for value 1").fill("#f02a2a");
  await dialog.getByRole("checkbox", { name: "Status", exact: true }).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Row colours saved.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();

  await expect(row).toHaveAttribute("data-colour", "#f02a2a", { timeout: 15_000 });
  const statusCell = row.locator("td").filter({ hasText: "Open" }).last();
  expect(await bg(statusCell)).toBe("rgb(240, 42, 42)");
  expect(await bg(row.locator("td").filter({ has: page.getByRole("link", { name: subject }) }))).not.toBe("rgb(240, 42, 42)");

  // Switched off, the rows are plain again; the Card view's switch waits for it.
  await openDetails(menu(page));
  await menu(page).getByRole("switch", { name: "Row colours", exact: true }).click();
  await expect(row).not.toHaveAttribute("data-colour", { timeout: 15_000 });
  await expect(menu(page).getByRole("switch", { name: "Row colours in Card view" })).toBeDisabled();

  // On again, and in the Card view too.
  await menu(page).getByRole("switch", { name: "Row colours", exact: true }).click();
  await expect(row).toHaveAttribute("data-colour", "#f02a2a", { timeout: 15_000 });
  await page.goto(`${listUrl}&layout=card`);
  const card = page.locator("li").filter({ has: page.getByRole("link", { name: subject }) });
  await expect(card).toHaveCount(1);
  await expect(card).not.toHaveAttribute("data-colour");
  await openDetails(menu(page));
  await menu(page).getByRole("switch", { name: "Row colours in Card view" }).click();
  await expect(card).toHaveAttribute("data-colour", "#f02a2a", { timeout: 15_000 });

  await resetColours(page);
  await page.goto(listUrl);
  await expect(row).not.toHaveAttribute("data-colour");
});
