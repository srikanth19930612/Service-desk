// Phase 66: an asset lent to a department, and a consumable given to one and then changed.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("an asset is lent to a department and returned", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/assets/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P66 Projector");
  await page.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P66 Projector" })).toBeVisible();
  const path = new URL(page.url()).pathname;
  await page.goto(`${path}?tab=loans`);
  // Not both a person and a department.
  await page.getByRole("combobox", { name: "Borrower" }).fill("E2E Requester");
  await page.getByRole("option", { name: /E2E Requester/ }).getByRole("button").click();
  await page.getByLabel("Or a department").selectOption({ label: "Finance" });
  await page.getByRole("button", { name: "Lend", exact: true }).click();
  await expect(page.getByText("Choose a person or a department, not both.")).toBeVisible();
  await page.reload();
  await page.getByLabel("Or a department").selectOption({ label: "Finance" });
  await page.getByRole("button", { name: "Lend", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Finance (department)" })).toBeVisible();
  await page.getByRole("button", { name: "Mark returned" }).click();
  // The loan closes and the asset can be lent again.
  await expect(page.getByRole("button", { name: "Mark returned" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Lend this asset" })).toBeVisible();
  await page.goto(`${path}?tab=history`);
  await expect(page.getByText(/To Finance, due/)).toBeVisible();
});

test("a consumable is given to a department and the amount changed", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/assets/consumables/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P66 Lanyards");
  await page.getByRole("button", { name: "Create consumable" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P66 Lanyards" })).toBeVisible();
  await page.getByLabel("Quantity received").fill("10");
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(page.getByText("Received. 10 each in stock.")).toBeVisible();

  await page.getByLabel("Quantity issued").fill("3");
  await page.getByLabel("Or a department").selectOption({ label: "IT" });
  await page.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(page.getByText("Issued. 7 each in stock.")).toBeVisible();
  const issued = page.getByRole("row").filter({ hasText: "IT (department)" });
  await expect(issued).toBeVisible();

  await issued.getByText("Change", { exact: true }).click();
  await issued.getByLabel("Amount given").fill("5");
  await issued.getByRole("button", { name: "Save allocation" }).click();
  await expect(page.getByText("Allocation changed. 5 each in stock.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Allocation changed", exact: true })).toBeVisible();
});
