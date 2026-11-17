import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 223: number conditions in custom views, as the reference words them (greater than, less
// than, between ...), on the project list's Estimated cost.

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

async function createProject(page: Page, title: string, cost: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Estimated cost", { exact: true }).fill(cost);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(title) })).toBeVisible({ timeout: 30_000 });
}

test("a project custom view on the estimated cost: a range either way round, then greater than", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const small = `E2E P223 ${run} Small`;
  const medium = `E2E P223 ${run} Medium`;
  const large = `E2E P223 ${run} Large`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createProject(page, small, "120.50");
  await createProject(page, medium, "1500");
  await createProject(page, large, "98000");

  await page.goto(`/projects?view=all&q=${encodeURIComponent(`E2E P223 ${run}`)}`);
  for (const t of [small, medium, large]) await expect(page.getByRole("link", { name: t })).toBeVisible({ timeout: 30_000 });

  // The number operators in the reference's words.
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  await form.getByLabel("Column 1").selectOption({ label: "Estimated cost" });
  await expect(form.getByLabel("Operator 1").locator("option")).toHaveText(["is", "is not", "greater than", "less than", "greater than or equal to", "less than or equal to", "between", "not between", "is empty", "is not empty"]);

  // Between needs both ends; they may come either way round.
  await form.getByLabel("Operator 1").selectOption({ label: "between" });
  await form.getByLabel("From 1").fill("2000");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(form.getByRole("alert")).toHaveText("Row 1: enter both numbers.");
  await form.getByLabel("To 1").fill("100");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=/);
  await expect(page.getByRole("link", { name: small })).toBeVisible();
  await expect(page.getByRole("link", { name: medium })).toBeVisible();
  await expect(page.getByRole("link", { name: large })).toHaveCount(0);

  // The builder opens on the conditions shown: now greater than 1,500 (not equal to it).
  await openDetails(menu(page, "custom-view"));
  await form.getByLabel("Operator 1").selectOption({ label: "greater than" });
  await form.getByLabel("Value 1").fill("1500");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: large })).toBeVisible();
  await expect(page.getByRole("link", { name: medium })).toHaveCount(0);
  await expect(page.getByRole("link", { name: small })).toHaveCount(0);
});
