import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const db = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { stdio: "inherit", shell: true });

// Phase 277: the purchase order form draws a row for every line an order has, with empty rows after
// them and "Add line" for more, and its action reads every row. Before, it drew and read eight, and
// a save replaces all the lines: an order with more lost the rest the first time it was edited.
// Global setup removes "E2E " records.

const row = (page: Page, n: number, box: string) => page.getByLabel(`Line ${n} ${box}`, { exact: true });
const itemCells = (page: Page) => page.getByRole("cell", { name: /^P277 item \d+$/ });

/** Adds row `n` with Add line (a click before the page has hydrated adds nothing, so it is repeated). */
async function addRow(page: Page, n: number) {
  const box = row(page, n, "description");
  await expect(async () => {
    if (!(await box.count())) await page.getByRole("button", { name: "Add line" }).click();
    await expect(box).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

test("an order with twelve lines, as restocking makes them, keeps them all when only its title is edited", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P277 stored ${Date.now().toString(36).slice(-5)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/purchases/new");
  await page.getByLabel("Title", { exact: true }).fill(name);
  await row(page, 1, "description").fill("P277 item 1");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];
  // Twelve lines, made without the form.
  db("po-lines", url.split("/").pop()!, "12", "P277 item");
  await page.reload();
  await expect(itemCells(page)).toHaveCount(12);

  await page.goto(`${url}/edit`);
  await expect(row(page, 1, "description")).toHaveValue("P277 item 1");
  await page.getByLabel("Title", { exact: true }).fill(`${name} (renamed)`);
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(url, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: `${name} (renamed)` })).toBeVisible();
  // Every line is still there (the eight-row form kept the first eight).
  await expect(itemCells(page)).toHaveCount(12);
  await expect(page.getByRole("cell", { name: "P277 item 12", exact: true })).toBeVisible();
});

test("a purchase order with more lines than the form starts with keeps them all when edited", async ({ page }) => {
  test.setTimeout(300_000);
  const name = `E2E P277 ${Date.now().toString(36).slice(-5)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A new order's form starts with eight rows; Add line gives a ninth and a tenth, each taking the focus.
  await page.goto("/purchases/new");
  await page.getByLabel("Title", { exact: true }).fill(name);
  await expect(row(page, 8, "description")).toBeVisible();
  await expect(row(page, 9, "description")).toHaveCount(0);
  await addRow(page, 9);
  await addRow(page, 10);
  await expect(row(page, 10, "product")).toBeFocused();
  await expect(row(page, 11, "description")).toHaveCount(0);
  for (let n = 1; n <= 10; n++) {
    await row(page, n, "description").fill(`P277 item ${n}`);
    await row(page, n, "quantity").fill(String(n));
    await row(page, n, "unit price").fill("10");
  }
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];
  await expect(itemCells(page)).toHaveCount(10);

  // Its edit form shows all ten, and two empty rows after them.
  await page.goto(`${url}/edit`);
  await expect(row(page, 10, "description")).toHaveValue("P277 item 10");
  await expect(row(page, 10, "quantity")).toHaveValue("10");
  await expect(row(page, 12, "description")).toHaveValue("");
  await expect(row(page, 13, "description")).toHaveCount(0);

  // Only the title is changed: every line stays, and the history records the title alone.
  await page.getByLabel("Title", { exact: true }).fill(`${name} (renamed)`);
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(url, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: `${name} (renamed)` })).toBeVisible();
  await expect(itemCells(page)).toHaveCount(10);
  await page.goto(`${url}?tab=history`);
  await expect(page.getByText(`Title: ${name} → ${name} (renamed)`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Lines: /)).toHaveCount(0);

  // A page with rows for only eight of the ten lines (as the form drew them before) cannot save:
  // the rows past the eighth are switched off here, so they are not sent.
  await page.goto(`${url}/edit`);
  await expect(row(page, 10, "description")).toHaveValue("P277 item 10");
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[name^="line_"]')) if (Number(el.name.split("_").pop()) >= 8) el.disabled = true;
  });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("This order has 10 lines and this page shows 8, so saving would delete the rest. Open the order again to change it.")).toBeVisible({ timeout: 15_000 });
  await page.goto(url);
  await expect(itemCells(page)).toHaveCount(10);

  // A line cleared on a page that shows them all is removed, and the history says so.
  await page.goto(`${url}/edit`);
  await row(page, 3, "description").fill("");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(url, { timeout: 30_000 });
  await expect(itemCells(page)).toHaveCount(9);
  await expect(page.getByRole("cell", { name: "P277 item 3", exact: true })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "P277 item 10", exact: true })).toBeVisible();
  await page.goto(`${url}?tab=history`);
  await expect(page.getByText(/Lines: 1 × P277 item 1 at 10\.00/).first()).toBeVisible({ timeout: 15_000 });
});

test("an added row keeps what was typed when the save is refused", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P277 kept ${Date.now().toString(36).slice(-5)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/purchases/new");
  await addRow(page, 9);
  await row(page, 9, "description").fill("P277 item 9");
  await row(page, 9, "unit price").fill("12.50");
  // No title: refused, and the ninth row is still there with what it held.
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Enter a title.").first()).toBeVisible({ timeout: 15_000 });
  await expect(row(page, 9, "description")).toHaveValue("P277 item 9");
  await expect(row(page, 9, "unit price")).toHaveValue("12.50");
  await page.getByLabel("Title", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  await expect(itemCells(page)).toHaveCount(1);
});

test("Add line stops at the most lines an order holds", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/purchases/new");
  const add = page.getByRole("button", { name: "Add line" });
  await expect(add).toBeEnabled();
  await expect(page.getByText("An order holds up to 100 lines.")).toHaveCount(0);
  for (let n = 9; n <= 100; n++) await addRow(page, n);
  await expect(row(page, 100, "description")).toBeVisible();
  await expect(add).toBeDisabled();
  await expect(page.getByText("An order holds up to 100 lines.")).toBeVisible();
  await expect(row(page, 101, "description")).toHaveCount(0);
});
