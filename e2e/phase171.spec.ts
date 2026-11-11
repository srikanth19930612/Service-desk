import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, openDetails, signIn } from "./helpers";

// Phase 171: CMDB baselines (CMDB > Baseline configurations). A configuration says which CIs
// a baseline captures; baselines are taken by hand, then compared with each other, or a CI
// with how it is now.

async function newCi(page: Page, name: string) {
  await page.goto("/cmdb/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("CI type").selectOption({ label: "Application" });
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return new URL(page.url()).pathname;
}

async function takeBaseline(page: Page, name: string) {
  await openDetails(page.locator('details[data-item="create-baseline"]'));
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create baseline" }).last().click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("a baseline captures CIs, and later baselines and the CIs now are compared with it", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const n = { app: `E2E P171 ${run} Pay app`, db: `E2E P171 ${run} Pay db`, config: `E2E P171 Payments ${run}` };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const app = await newCi(page, n.app);
  const db = await newCi(page, n.db);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add", exact: true }) });
  await page.goto(app);
  await form.getByLabel("Relationship").selectOption({ label: "depends on / is needed by" });
  await form.getByLabel("Other CI (exact name)").fill(n.db);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Relationship added.")).toBeVisible();

  // A configuration from the CMDB tree: one CI type, narrowed by name; Preview counts the CIs.
  await page.goto("/cmdb");
  await page.getByRole("link", { name: /Baseline configurations/ }).first().click();
  await page.getByRole("link", { name: "New baseline configuration" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Enter a name.")).toBeVisible();
  await expect(page.getByText("Choose a CI type in every block.")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill(n.config);
  await page.getByLabel("CI type", { exact: true }).selectOption({ label: "Application" });
  await page.getByLabel("Name contains").fill(`E2E P171 ${run}`);
  await page.getByRole("button", { name: "Add CI type" }).click();
  await expect(page.getByLabel("CI type", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Remove CI type 2" }).click();
  await expect(page.getByLabel("CI type", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Preview CIs" }).click();
  const preview = page.locator('[data-item="preview"]');
  await expect(preview.getByRole("row", { name: /Application/ })).toContainText("2");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: n.config })).toBeVisible();
  await expect(page.locator('[data-item="applies-to"]')).toContainText(`Application and the types under it, name contains “E2E P171 ${run}”`);
  await expect(page.locator('aside [data-item="preview"]')).toContainText("All CIs2");

  // Version 1 captures both CIs.
  await takeBaseline(page, "Before the upgrade");
  await expect(page.getByText("Version 1", { exact: true })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: n.app })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: n.db })).toBeVisible();
  const v1 = new URL(page.url()).pathname;

  // The app changes and the database goes; version 2 is taken.
  await page.goto(`${app}/edit`);
  await page.getByLabel("Description").fill("Moved to the new cluster");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: n.app })).toBeVisible();
  await page.goto(db);
  page.once("dialog", (d) => d.accept());
  await openActions(page);
  await page.getByRole("button", { name: "Delete" }).click();
  await page.waitForURL(/\/cmdb$/);
  await page.goto(v1.replace(/\/versions\/1$/, ""));
  await takeBaseline(page, "After the upgrade");

  // Comparing the two: the app changed, the database was removed (deleted since).
  await page.goto(v1.replace(/\/versions\/1$/, ""));
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Compare baselines" })).toBeVisible();
  await expect(page.locator('[data-count="changed"]')).toHaveText("1");
  await expect(page.locator('[data-count="removed"]')).toHaveText("1");
  const removed = page.getByRole("region", { name: "Removed CIs" });
  await expect(removed.getByRole("row").filter({ hasText: n.db })).toContainText("Deleted since");
  await page.getByRole("link", { name: `Compare ${n.app}` }).click();

  // One CI, version 1 against version 2: the changed field is marked; the lost relationship listed.
  await expect(page.getByRole("heading", { level: 1, name: n.app })).toBeVisible();
  const description = page.getByRole("row", { name: /Description/ });
  await expect(description).toContainText("Changed");
  await expect(description).toContainText("Moved to the new cluster");
  await expect(page.locator('[data-item="changed-count"]')).toHaveText("1 field changed.");
  await page.getByRole("link", { name: "Modified fields" }).click();
  await expect(page.getByRole("row", { name: /^State/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Description/ })).toBeVisible();
  await page.getByRole("link", { name: /Removed relationships \(1\)/ }).click();
  await expect(page.getByRole("row").filter({ hasText: n.db })).toContainText("(deleted)");

  // The CI's own page lists the baselines that captured it; compare one with now.
  await page.goto(`${app}?tab=baselines`);
  await expect(page.getByRole("row").filter({ hasText: "Version 1 · Before the upgrade" })).toBeVisible();
  await page.getByRole("link", { name: `Compare version 2 of ${n.config} with now` }).click();
  await expect(page.locator('[data-item="changed-count"]')).toHaveText("No field changed.");
  await expect(page.locator('[data-item="sides"]')).toContainText("Current values");

  // Baseline creation can be switched off; the configuration then takes no baselines.
  await page.goto("/cmdb/baselines");
  const row = page.getByRole("row").filter({ hasText: n.config });
  await expect(row.getByRole("cell").nth(3)).toHaveText("2");
  const toggle = row.getByRole("switch", { name: `Baseline creation for ${n.config}` });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await row.getByRole("link", { name: n.config, exact: true }).click();
  await openDetails(page.locator('details[data-item="create-baseline"]'));
  await expect(page.getByText("Baseline creation is turned off for this configuration.")).toBeVisible();

  // Deleting the configuration takes its baselines; the CIs stay.
  await page.goto("/cmdb/baselines");
  page.once("dialog", (d) => {
    expect(d.message()).toContain("and its 2 baselines");
    void d.accept();
  });
  await page.getByRole("row").filter({ hasText: n.config }).getByRole("button", { name: `Delete ${n.config}` }).click();
  await expect(page.getByRole("row").filter({ hasText: n.config })).toHaveCount(0);
  await page.goto(app);
  await expect(page.getByRole("heading", { level: 1, name: n.app })).toBeVisible();
});
