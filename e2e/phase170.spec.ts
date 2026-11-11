import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, openDetails, signIn } from "./helpers";

// Phase 170: business views (CMDB > Business views), saved diagrams of the CIs around a base
// CI: expand CIs to show their relationships, add relationships from the diagram, arrange,
// save, read the view's details and export it.

async function newCi(page: Page, name: string) {
  await page.goto("/cmdb/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("CI type").selectOption({ label: "Application" });
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return new URL(page.url()).pathname;
}

async function relate(page: Page, ciPath: string, type: string, other: string) {
  await page.goto(ciPath);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add", exact: true }) });
  await form.getByLabel("Relationship").selectOption({ label: type });
  await form.getByLabel("Other CI (exact name)").fill(other);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Relationship added.")).toBeVisible();
}

const status = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

test("a business view draws a CI's relationships, adds one, and keeps its arrangement", async ({ page }) => {
  test.setTimeout(240_000);
  // Names unique to the run, so a retry does not meet the first attempt's records.
  const run = Date.now().toString(36).slice(-5);
  const n = { app: `E2E P170 Shop app ${run}`, db: `E2E P170 Shop db ${run}`, host: `E2E P170 Web host ${run}`, backup: `E2E P170 Backup store ${run}`, view: `E2E P170 Shop service ${run}` };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const app = await newCi(page, n.app);
  const db = await newCi(page, n.db);
  await newCi(page, n.host);
  await newCi(page, n.backup);
  await relate(page, app, "depends on / is needed by", n.db);
  await relate(page, db, "runs on / hosts", n.host);

  // From the CI's Actions menu, with the CI as the base.
  await page.goto(app);
  await openActions(page);
  await page.getByRole("link", { name: "New business view" }).click();
  await expect(page.getByText(`${n.app} (Application)`)).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Enter a name.")).toBeVisible();
  await page.getByLabel("Business view name").fill(n.view);
  await page.getByLabel("Description").fill("Everything the shop needs");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: n.view })).toBeVisible();

  // The base CI shows its relationships; others wait to be expanded.
  const diagram = page.getByRole("group", { name: `Diagram of ${n.view}` });
  const node = (name: string) => diagram.getByRole("button", { name: `${name}, Application`, exact: true });
  await expect(diagram.getByRole("button", { name: `${n.app}, Application, the base CI` })).toBeVisible();
  await expect(diagram.getByRole("button", { name: `${n.db}, Application`, exact: true })).toBeVisible();
  await expect(diagram.getByRole("button", { name: `${n.host}, Application`, exact: true })).toHaveCount(0);
  await diagram.getByRole("button", { name: `Show the relationships of ${n.db} (2)` }).click();
  await expect(diagram.getByRole("button", { name: `${n.host}, Application`, exact: true })).toBeVisible();
  await expect(diagram.getByRole("button", { name: `Hide the relationships of ${n.db}` })).toHaveAttribute("aria-expanded", "true");

  // In the free layout a CI moves with the arrow keys; changes can be discarded.
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeEnabled();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(save).toBeDisabled();
  await expect(diagram.getByRole("button", { name: `${n.host}, Application`, exact: true })).toHaveCount(0);
  await diagram.getByRole("button", { name: `Show the relationships of ${n.db} (2)` }).click();
  await diagram.getByRole("button", { name: `${n.host}, Application`, exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(save).toBeEnabled();

  // "+" on a CI adds relationships to several CIs at once; it is reached with the keyboard.
  await diagram.getByRole("button", { name: `Add a relationship to ${n.host}` }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Add a relationship" });
  await dialog.getByLabel("Relationship").selectOption({ label: `${n.host} connects to …` });
  await dialog.getByRole("combobox", { name: "Related CIs" }).fill(n.backup);
  await dialog.getByRole("option", { name: new RegExp(n.backup) }).click();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(status(page, `Related to ${n.backup}.`)).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(diagram.getByRole("button", { name: `${n.backup}, Application`, exact: true })).toBeVisible();

  // Top down, saved, and still so after a reload.
  await page.getByRole("radio", { name: "Top down" }).click();
  await save.click();
  await expect(status(page, "Business view saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Top down" })).toHaveAttribute("aria-checked", "true");
  await expect(diagram.getByRole("button", { name: `${n.backup}, Application`, exact: true })).toBeVisible();
  await openDetails(page.locator('[data-item="relationship-list"]'));
  await expect(page.locator('[data-item="relationship-list"] tr').filter({ hasText: n.db }).filter({ hasText: "runs on" })).toContainText(n.host);

  // A CI's details open beside the diagram.
  await node(n.db).click();
  const ciPanel = page.getByRole("complementary", { name: "CI details" });
  await expect(ciPanel.getByRole("heading", { name: n.db })).toBeFocused();
  await expect(ciPanel.getByRole("link", { name: "Open the CI" })).toHaveAttribute("href", db);
  await page.keyboard.press("Escape");
  await expect(ciPanel).toBeHidden();

  // The view's details: who made it, what it shows, linked records.
  await openDetails(page.locator('details[data-menu="view-actions"]'));
  await page.getByRole("button", { name: "Business view details" }).click();
  const details = page.getByRole("complementary", { name: "Business view details" });
  await expect(details).toContainText("Everything the shop needs");
  await expect(details.locator("li").filter({ hasText: "All CIs" })).toContainText("4");
  await expect(details.locator('[data-count="problems"]')).toHaveText("0 / 0");
  await details.getByRole("button", { name: "Close the panel" }).click();

  // CSV of the saved view.
  await openDetails(page.locator('details[data-menu="view-actions"]'));
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV (as saved)" }).click();
  const csv = await readFile((await (await download).path())!, "utf8");
  expect(csv.split("\r\n")[0]).toBe("From CI,From CI type,Relationship,To CI,To CI type");
  expect(csv).toContain(`${n.db},Application,runs on,${n.host},Application`);
  expect(csv).toContain(`${n.host},Application,connects to,${n.backup},Application`);

  // The list, as rows and as cards; deleting the view leaves the CIs.
  await page.goto("/cmdb");
  await page.getByRole("link", { name: /Business views/ }).first().click();
  const row = page.getByRole("row").filter({ hasText: n.view });
  await expect(row).toContainText(n.app);
  await page.getByRole("link", { name: "Cards" }).click();
  await expect(page.getByRole("img", { name: `Diagram of ${n.view}` })).toBeVisible();
  await page.getByRole("link", { name: "List" }).click();
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: `Delete ${n.view}` }).click();
  await expect(page.getByRole("row").filter({ hasText: n.view })).toHaveCount(0);
  await page.goto(app);
  await expect(page.getByRole("heading", { level: 1, name: n.app })).toBeVisible();
});
