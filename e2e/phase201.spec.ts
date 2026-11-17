// Phase 201: a release's Impact details and Checklist, as the reference's Planning has them: the four
// sections in its order, each naming who last changed it, the history, the change's Planning with
// the same lines, and Copy release offering both (global setup removes the "E2E " records).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

const plan = (page: Page) => page.locator("form").filter({ has: page.locator('[data-plan="impactDetails"]') });
const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test("a release's Impact details and Checklist", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P201 ${run} Directory upgrade`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const releaseUrl = page.url().split("?")[0];

  // The four sections in the reference's order, nothing changed yet.
  await page.goto(`${releaseUrl}?tab=planning`);
  await expect(plan(page).locator("[data-plan]")).toHaveCount(4);
  expect(await plan(page).locator("[data-plan]").evaluateAll((els) => els.map((e) => e.getAttribute("data-plan")))).toEqual(["impactDetails", "rolloutPlan", "backoutPlan", "checklist"]);
  await expect(plan(page).getByText(/^Updated by/)).toHaveCount(0);

  // Two sections filled in: each names who changed it; the others say nothing.
  await plan(page).getByRole("textbox", { name: "Impact details" }).fill("Sign-in is slow for an hour.");
  await plan(page).getByRole("textbox", { name: "Checklist" }).fill("Backups checked.");
  await plan(page).getByRole("button", { name: "Save" }).click();
  await expect(plan(page).getByText("Plan saved.")).toBeVisible({ timeout: 15_000 });
  await expect(section(page, "Impact details")).toContainText(/Updated by E2E Admin on /);
  await expect(section(page, "Checklist")).toContainText(/Updated by E2E Admin on /);
  await expect(section(page, "Rollout plan")).not.toContainText("Updated by");
  await expect(plan(page).getByRole("textbox", { name: "Checklist" })).toHaveValue("Backups checked.");

  // The history names them.
  await page.goto(`${releaseUrl}?tab=history`);
  await expect(page.getByText("Impact details").first()).toBeVisible();
  await expect(page.getByText("Checklist").first()).toBeVisible();

  // Copy release offers both under Planning; the copy brings only the ticked one.
  await page.goto(releaseUrl);
  await openActions(page);
  await page.locator('details[data-menu="actions"]').getByRole("link", { name: "Copy release", exact: true }).click();
  await expect(page.getByLabel("Planning: Impact details")).toBeChecked();
  await page.getByLabel("Planning: Checklist").uncheck();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New release" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Title", { exact: true }).fill(`${title} (copy)`);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${title} (copy)` })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${page.url().split("?")[0]}?tab=planning`);
  await expect(plan(page).getByRole("textbox", { name: "Impact details" })).toHaveValue("Sign-in is slow for an hour.");
  await expect(plan(page).getByRole("textbox", { name: "Checklist" })).toHaveValue("");

  // A change's Planning has the same sections and lines, its Impact now named as the reference names it.
  const change = `E2E P201 ${run} Rotate keys`;
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(change);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: change })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${page.url().split("?")[0]}?tab=planning`);
  await expect(plan(page).locator("[data-plan]")).toHaveCount(4);
  await expect(plan(page).getByRole("textbox", { name: "Impact details" })).toBeVisible();
});
