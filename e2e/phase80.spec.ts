// Phase 80: search in columns on the request list, and technicians setting their own availability.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

async function setMode(page: Page, label: RegExp) {
  await page.goto("/admin/request-settings");
  const form = page.locator("form").filter({ has: page.getByLabel("Incident prefix") });
  await form.getByRole("radiogroup", { name: "Technician availability" }).getByRole("radio", { name: label }).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
}

test("the list searches in columns", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  for (const subject of ["E2E P80 e2e-p80 keyboard", "E2E P80 e2e-p80 mouse"]) {
    await page.goto("/requests/new");
    await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
    await page.getByLabel("Subject *").fill(subject);
    await page.getByRole("button", { name: "Create request" }).click();
    await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  }

  await page.goto("/requests?view=all");
  await page.getByRole("button", { name: "Search in columns" }).click();
  await page.getByLabel("Search Subject").fill("e2e-p80 KEYB");
  await page.getByLabel("Search Requester").fill("E2E Requester");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(page).toHaveURL(/cs_subject=/);
  await expect(page.getByRole("link", { name: "E2E P80 e2e-p80 keyboard" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E P80 e2e-p80 mouse" })).toHaveCount(0);
  // The boxes stay open and filled; Clear drops them.
  await expect(page.getByLabel("Search Subject")).toHaveValue("e2e-p80 KEYB");
  await page.locator("tr[data-column-search]").getByRole("link", { name: "Clear" }).click();
  await expect(page).not.toHaveURL(/cs_subject=/);
  await expect(page.getByRole("link", { name: "E2E P80 e2e-p80 mouse" })).toBeVisible();
});

test("a technician marks themself unavailable when the settings allow it", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setMode(page, /Set by system, but technician can modify/);
  try {
    await page.goto("/team");
    const menu = page.locator('details[data-menu="account"]');
    await openDetails(menu);
    await expect(menu.locator("[data-availability]")).toContainText("Available");
    await menu.getByRole("button", { name: "Mark me unavailable" }).click();
    await openDetails(menu);
    await expect(menu.locator('[data-availability="unavailable"]')).toContainText("(set by you)");
    await expect(page.getByText("E2E Admin · marked unavailable")).toBeVisible();
    await menu.getByRole("button", { name: "Clear my mark" }).click();
    await openDetails(menu);
    await expect(menu.locator('[data-availability="available"]')).toBeVisible();
    await expect(page.getByText("E2E Admin · marked unavailable")).toHaveCount(0);

    // Set by system: no buttons, the status is shown only.
    await setMode(page, /Set by system \(from leave\)/);
    await openDetails(menu);
    await expect(menu.locator("[data-availability]")).toBeVisible();
    await expect(menu.getByRole("button", { name: /Mark me/ })).toHaveCount(0);
  } finally {
    await setMode(page, /Set by system \(from leave\)/);
  }
});
