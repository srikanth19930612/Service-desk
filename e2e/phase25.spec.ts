import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a consumable below its reorder level is restocked through a draft purchase order", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/assets/consumables/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E Restock toner");
  await page.getByLabel("Reorder level").fill("2");
  await page.getByRole("button", { name: "Create consumable" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Restock toner" })).toBeVisible();

  await page.goto("/assets/replenishment");
  for (const box of await page.getByRole("checkbox").all()) await box.uncheck();
  await page.getByLabel("Order E2E Restock toner").check();
  await page.getByRole("button", { name: "Start purchase orders" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Restock: E2E Restock toner" })).toBeVisible();

  await page.goto("/assets/acknowledgements");
  await expect(page.getByRole("heading", { level: 1, name: "Asset acknowledgements" })).toBeVisible();
  await page.goto("/assets/allocation");
  await expect(page.getByRole("heading", { level: 1, name: "Asset allocation" })).toBeVisible();
});
