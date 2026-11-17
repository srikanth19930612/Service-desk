import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, pickTemplate, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function pickPerson(page: Page, label: string, name: string) {
  await page.getByRole("combobox", { name: label }).fill(name);
  await page.getByRole("option", { name: new RegExp(name) }).first().getByRole("button").click();
}

test("a technician adds a standalone activity and completes it", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/activities");
  await page.getByRole("link", { name: "New activity" }).click();
  await page.getByLabel("Title").fill("E2E Renew the wildcard certificate");
  await page.getByRole("button", { name: "Create activity" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Renew the wildcard certificate" })).toBeVisible();
  await page.getByRole("button", { name: "Mark complete" }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();

  await page.goto("/activities?view=mine-any");
  const row = page.getByRole("row").filter({ hasText: "E2E Renew the wildcard certificate" });
  await expect(row.getByText("Completed")).toBeVisible();
  await expect(row.getByText("Associated Module: General")).toBeVisible();
});

test("a release template prefills a new release and adds stage tasks", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/release-templates/new");
  await page.getByLabel("Template name").fill("E2E Monthly patch");
  await page.getByLabel("Release title").fill("E2E Patch release");
  await page.getByLabel("Tasks").fill("Tsting: typo");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/is not a release stage/)).toBeVisible();
  await page.getByLabel("Tasks").fill("Testing: Run the regression suite\nWrite the notes");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Monthly patch" })).toBeVisible();

  await page.goto("/releases/new");
  await pickTemplate(page, "E2E Monthly patch");
  await expect(page.getByText("2 task(s) are added when you create the release.")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("E2E Patch release");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Patch release" })).toBeVisible();
  await page.goto(`${page.url().split("?")[0]}?tab=tasks`);
  await expect(page.getByText("Run the regression suite")).toBeVisible();
});

test("assets are browsed by type and assigned in bulk", async ({ page }) => {
  await asAdmin(page);
  for (const name of ["E2E Bulk laptop one", "E2E Bulk laptop two"]) {
    await page.goto("/assets/new");
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
    await page.getByRole("button", { name: "Add asset" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  }
  await page.goto("/assets?q=E2E%20Bulk%20laptop");
  const tree = page.getByRole("navigation", { name: "Asset types" });
  await tree.getByRole("link", { name: /^IT assets/ }).last().click();
  await expect(page.getByRole("heading", { level: 1, name: "IT assets" })).toBeVisible();

  await page.goto("/assets?q=E2E%20Bulk%20laptop");
  await page.getByRole("checkbox", { name: "Select all assets on this page" }).check();
  await openDetails(page.locator('details[data-menu="bulk"]'));
  await pickPerson(page, "Person (for assigning)", "E2E Requester");
  await page.getByRole("button", { name: "Apply to selected" }).click();
  await expect(page.getByText("2 assigned.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "E2E Bulk laptop one" }).getByText("E2E Requester")).toBeVisible();
});

test("consumables are received, issued and flagged when low", async ({ page }) => {
  // A name of its own each run: a first attempt's consumable would otherwise make the retry's link ambiguous.
  const mouse = `E2E Wireless mouse ${Date.now().toString(36).slice(-5)}`;
  await asAdmin(page);
  await page.goto("/assets/consumables/new");
  await page.getByLabel("Name", { exact: true }).fill(mouse);
  await page.getByLabel("Reorder level").fill("2");
  await page.getByRole("button", { name: "Create consumable" }).click();
  await expect(page.getByRole("heading", { level: 1, name: mouse })).toBeVisible();

  await page.getByLabel("Quantity received").fill("5");
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(page.getByText("Received. 5 each in stock.")).toBeVisible();

  await page.getByLabel("Quantity issued").fill("9");
  await pickPerson(page, "Issued to", "E2E Requester");
  await page.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(page.getByText("Only 5 in stock.").first()).toBeVisible();
  await page.getByLabel("Quantity issued").fill("4");
  await page.getByRole("button", { name: "Issue", exact: true }).click();
  await expect(page.getByText("Issued. 1 each in stock.")).toBeVisible({ timeout: 15_000 });

  await page.goto("/assets/consumables?view=low");
  await expect(page.getByRole("link", { name: mouse })).toBeVisible();
});
