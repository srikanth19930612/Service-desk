// Phase 195: the purchase order list's Data Export (CSV), as the reference has it: its three choices,
// the current view (its search and sort) by default, the ticked rows, all data, a message when
// nothing is ticked, and no export in the trash (global setup removes the "E2E " orders).
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

async function createOrder(page: Page, title: string) {
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill("2");
  await page.getByLabel("Line 1 unit price").fill("280");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page) => page.locator('details[data-menu="export"]');

/** Opens the export menu, picks a choice, exports and returns the file's name and its order names. */
async function exportAs(page: Page, choice: string, prefix: string) {
  await openDetails(menu(page));
  await menu(page).getByRole("radio", { name: choice }).check();
  const [download] = await Promise.all([page.waitForEvent("download"), menu(page).getByRole("button", { name: "Export", exact: true }).click()]);
  const text = readFileSync((await download.path())!, "utf8");
  const lines = text.replace(/^﻿/, "").split("\r\n");
  return { name: download.suggestedFilename(), header: lines[0], names: lines.slice(1).map((l) => l.split(",")[1]).filter((n) => n?.startsWith(prefix)) };
}

test("the purchase order list exports the current view, the ticked rows or all data as CSV", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const prefix = `E2E P195 ${run}`;
  const desks = `${prefix} Desks`;
  const chairs = `${prefix} Chairs`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createOrder(page, desks);
  await createOrder(page, chairs);
  const search = encodeURIComponent(prefix);

  // The reference's three choices, the current view first chosen.
  await page.goto(`/purchases?view=all&q=${search}`);
  await openDetails(menu(page));
  await expect(menu(page).getByRole("radio")).toHaveCount(3);
  await expect(menu(page).getByRole("radio", { name: "All data (up to 10,000 records)" })).not.toBeChecked();
  await expect(menu(page).getByRole("radio", { name: "All data from the current view" })).toBeChecked();
  await expect(menu(page).getByRole("radio", { name: "Selected data from the current view" })).not.toBeChecked();
  await menu(page).getByRole("button", { name: "Cancel" }).click();
  await expect(menu(page)).not.toHaveAttribute("open", "");

  // The current view: its search, newest first, as a dated CSV with the order's columns.
  const view = await exportAs(page, "All data from the current view", prefix);
  expect(view.name).toMatch(/^purchase-orders-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(view.header.startsWith("PO #,Name,Status,Vendor,Requested by")).toBe(true);
  expect(view.names).toEqual([chairs, desks]);
  // The list stays where it was.
  await expect(page).toHaveURL(/\/purchases\?view=all/);

  // With the list sorted by name, the file is too.
  await page.goto(`/purchases?view=all&q=${search}&sort=title&dir=asc`);
  expect((await exportAs(page, "All data from the current view", prefix)).names).toEqual([chairs, desks]);
  await page.goto(`/purchases?view=all&q=${search}&sort=title&dir=desc`);
  expect((await exportAs(page, "All data from the current view", prefix)).names).toEqual([desks, chairs]);

  // The ticked rows only.
  await page.goto(`/purchases?view=all&q=${search}`);
  await page.getByRole("row").filter({ hasText: desks }).getByRole("checkbox").check();
  expect((await exportAs(page, "Selected data from the current view", prefix)).names).toEqual([desks]);

  // Nothing ticked: it says so, and nothing is downloaded.
  await page.getByRole("row").filter({ hasText: desks }).getByRole("checkbox").uncheck();
  await openDetails(menu(page));
  await menu(page).getByRole("radio", { name: "Selected data from the current view" }).check();
  await menu(page).getByRole("button", { name: "Export", exact: true }).click();
  await expect(menu(page).getByRole("alert")).toHaveText("Select the purchase orders to export.");
  await menu(page).getByRole("button", { name: "Cancel" }).click();

  // All data: whatever the search says.
  await page.goto(`/purchases?view=all&q=${encodeURIComponent(desks)}`);
  expect((await exportAs(page, "All data (up to 10,000 records)", prefix)).names).toEqual([chairs, desks]);

  // The trash has no export.
  await page.goto("/purchases?view=trash");
  await expect(page.getByText("Purchase orders in the trash will be deleted automatically")).toBeVisible();
  await expect(menu(page)).toHaveCount(0);

  // A technician who may not delete orders still ticks rows, Select all included, and exports them.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto(`/purchases?view=all&q=${search}`);
  await expect(tech.getByRole("button", { name: "Delete the selected purchase orders" })).toHaveCount(0);
  await tech.getByRole("checkbox", { name: "Select all purchase orders" }).check();
  await expect(tech.getByRole("row").filter({ hasText: desks }).getByRole("checkbox")).toBeChecked();
  await expect(tech.getByRole("row").filter({ hasText: chairs }).getByRole("checkbox")).toBeChecked();
  expect((await exportAs(tech, "Selected data from the current view", prefix)).names).toEqual([chairs, desks]);
  await ctx.close();
});
