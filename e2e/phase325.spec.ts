import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 325: the purchase order form's lines move up and down (Phase 277 left them in one order), and
// the order keeps the new order when saved. Global setup removes "E2E " records.

const row = (page: Page, n: number, box: string) => page.getByLabel(`Line ${n} ${box}`, { exact: true });
const itemCells = (page: Page) => page.getByRole("cell", { name: /^P325 item \d$/ });

test("purchase order lines are moved up and down and saved in the new order", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P325 ${Date.now().toString(36).slice(-5)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/purchases/new");
  await page.getByLabel("Title", { exact: true }).fill(name);
  for (let n = 1; n <= 3; n++) {
    await row(page, n, "description").fill(`P325 item ${n}`);
    await row(page, n, "quantity").fill(String(n));
    await row(page, n, "unit price").fill("10");
  }
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];
  await expect(itemCells(page)).toHaveText(["P325 item 1", "P325 item 2", "P325 item 3"]);

  await page.goto(`${url}/edit`);
  await expect(page.getByRole("button", { name: "Move line 1 up" })).toBeDisabled();
  // Line 3 up: it changes places with line 2, quantity and all, and the focus follows it.
  const up3 = page.getByRole("button", { name: "Move line 3 up" });
  await expect(async () => {
    await up3.click();
    await expect(row(page, 2, "description")).toHaveValue("P325 item 3", { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(row(page, 2, "quantity")).toHaveValue("3");
  await expect(row(page, 3, "description")).toHaveValue("P325 item 2");
  await expect(page.getByRole("button", { name: "Move line 2 up" })).toBeFocused();
  // Line 1 down, then back up: as it was.
  await page.getByRole("button", { name: "Move line 1 down" }).click();
  await expect(row(page, 1, "description")).toHaveValue("P325 item 3");
  await page.getByRole("button", { name: "Move line 2 up" }).click();
  await expect(row(page, 1, "description")).toHaveValue("P325 item 1");

  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(url, { timeout: 30_000 });
  await expect(itemCells(page)).toHaveText(["P325 item 1", "P325 item 3", "P325 item 2"]);
});
