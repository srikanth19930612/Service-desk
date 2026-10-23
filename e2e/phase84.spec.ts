// Phase 84: satisfaction levels (Setup > Satisfaction levels) and vendor additional fields.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("an admin edits the satisfaction levels", async ({ page }) => {
  test.setTimeout(120_000);
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/survey-levels");
  const list = page.getByRole("list", { name: "Satisfaction levels" });
  const names = () => list.locator("li").evaluateAll((li) => li.map((x) => x.getAttribute("data-level")));
  const before = await names();

  await page.getByLabel("New level (added at the good end)").fill("E2E Outstanding");
  await page.getByRole("button", { name: "Add level" }).click();
  await expect(list.locator('li[data-level="E2E Outstanding"]')).toBeVisible();
  // Move it up one place, rename it, then delete it: the list is as it was.
  await page.getByRole("button", { name: "Move E2E Outstanding up" }).click();
  await expect.poll(names).toEqual([...before.slice(0, -1), "E2E Outstanding", before[before.length - 1]]);
  const row = list.locator('li[data-level="E2E Outstanding"]');
  await row.getByRole("textbox").fill("E2E Superb");
  await row.getByRole("button", { name: "Rename" }).click();
  await expect(list.locator('li[data-level="E2E Superb"]')).toBeVisible();
  await list.locator('li[data-level="E2E Superb"]').getByRole("button", { name: "Delete" }).click();
  await expect.poll(names).toEqual(before);
});

test("vendors show and keep their additional fields", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/record-fields/new?module=VENDOR");
  await page.getByLabel("Label").fill("E2E p84 account number");
  await page.getByRole("button", { name: /create|save|add/i }).first().click();
  await expect(page).toHaveURL(/\/admin\/record-fields(\?|$)/);

  await page.goto("/admin/lookups/vendors/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P84 Supplier");
  await page.getByLabel("E2E p84 account number").fill("ACC-84");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/lookups\/vendors$/);
  await page.getByRole("link", { name: "E2E P84 Supplier" }).click();
  await expect(page.getByLabel("E2E p84 account number")).toHaveValue("ACC-84");
});
