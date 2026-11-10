// Phase 155: the column chooser on the contract and maintenance lists, kept for the person across
// visits and per list, and put back with Reset (so the other specs find the standard columns).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function choose(page: Page, on: string[], off: string[]) {
  await page.locator('summary[aria-label="Columns"]').click();
  for (const label of on) await page.getByRole("checkbox", { name: label, exact: true }).check();
  for (const label of off) await page.getByRole("checkbox", { name: label, exact: true }).uncheck();
  await page.getByRole("button", { name: "Show columns" }).click();
}

async function reset(page: Page) {
  await page.locator('summary[aria-label="Columns"]').click();
  await page.getByRole("button", { name: "Reset" }).click();
}

test("a person chooses the columns of the contract list, and they stay", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/contracts");
  await expect(page.getByRole("columnheader", { name: "Contract Vendor" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Owner" })).toHaveCount(0);

  await choose(page, ["Owner", "Value"], ["Contract Vendor"]);
  await expect(page.getByRole("columnheader", { name: "Owner" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Value" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Contract Vendor" })).toHaveCount(0);

  // Still there on another visit, and on other views of the list.
  await page.goto("/contracts?view=open");
  await expect(page.getByRole("columnheader", { name: "Owner" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Contract ID" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Name" })).toBeVisible();

  await reset(page);
  await expect(page.getByRole("columnheader", { name: "Contract Vendor" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Owner" })).toHaveCount(0);
});

test("each maintenance module keeps its own columns", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/maintenance?module=requests");
  await expect(page.getByRole("columnheader", { name: "Created Time" })).toBeVisible();
  await choose(page, ["Requester", "Runs"], ["Created Time"]);
  await expect(page.getByRole("columnheader", { name: "Requester" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Runs" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Created Time" })).toHaveCount(0);

  // Changes are as they were, under their own name for the technician.
  await page.goto("/maintenance?module=changes");
  await expect(page.getByRole("columnheader", { name: "Change Owner" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Created Time" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Runs" })).toHaveCount(0);

  await page.goto("/maintenance?module=requests");
  await expect(page.getByRole("columnheader", { name: "Runs" })).toBeVisible();
  await reset(page);
  await expect(page.getByRole("columnheader", { name: "Created Time" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Runs" })).toHaveCount(0);
});
