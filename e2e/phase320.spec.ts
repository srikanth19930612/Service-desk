import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 320: the purchase order form has a Remove beside each line, as the reference has a delete
// beside each item: the line goes from the form (with Undo) and from the order when it is saved.
// Before, a line was removed by clearing every box of its row. Global setup removes "E2E " records.

const row = (page: Page, n: number, box: string) => page.getByLabel(`Line ${n} ${box}`, { exact: true });
const itemCells = (page: Page) => page.getByRole("cell", { name: /^P320 item \d$/ });

test("a purchase order line is removed with its Remove, with Undo before saving", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P320 ${Date.now().toString(36).slice(-5)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/purchases/new");
  await page.getByLabel("Title", { exact: true }).fill(name);
  for (let n = 1; n <= 3; n++) {
    await row(page, n, "description").fill(`P320 item ${n}`);
    await row(page, n, "quantity").fill(String(n));
    await row(page, n, "unit price").fill("10");
  }
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];
  await expect(itemCells(page)).toHaveCount(3);

  await page.goto(`${url}/edit`);
  await expect(row(page, 2, "description")).toHaveValue("P320 item 2");
  // Remove, then Undo: the line comes back with what it held.
  const remove = page.getByRole("button", { name: "Remove line 2" });
  await expect(async () => {
    await remove.click();
    await expect(page.getByText("Line 2 is removed and goes when you save.")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(row(page, 2, "description")).toBeHidden();
  const undo = page.getByRole("button", { name: "Undo removing line 2" });
  await expect(undo).toBeFocused();
  await undo.click();
  await expect(row(page, 2, "description")).toHaveValue("P320 item 2");
  await expect(row(page, 2, "quantity")).toHaveValue("2");
  await expect(remove).toBeFocused();

  // Remove it again and save: the order keeps lines 1 and 3.
  await remove.click();
  await expect(page.getByText("Line 2 is removed and goes when you save.")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(url, { timeout: 30_000 });
  await expect(itemCells(page)).toHaveCount(2);
  await expect(page.getByRole("cell", { name: "P320 item 1", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "P320 item 3", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "P320 item 2", exact: true })).toHaveCount(0);
});
