// Phase 39: change and release roles with per-stage View / Edit / Approve, and stage sign-offs.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

test("Setup lists the change and release roles, and a custom role gets a stage grid", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/change-roles");
  for (const name of ["Change owner", "Change approver", "Implementer", "UAT owner", "CAB"]) await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await page.goto("/admin/release-roles");
  for (const name of ["Release manager", "QA manager", "Development lead"]) await expect(page.getByRole("link", { name, exact: true })).toBeVisible();

  // A name of its own per run, so a retry does not meet the role the first attempt saved.
  const role = `E2E P39 Security reviewer ${Date.now() % 100_000}`;
  await page.goto("/admin/change-roles/new");
  await page.getByLabel("Role name").fill(role);
  await page.getByLabel("Planning: view").check();
  await page.getByLabel("Planning: approve").check();
  await page.getByRole("button", { name: "Add role" }).click();
  await expect(page.getByRole("link", { name: role })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("row").filter({ hasText: role })).toContainText("Planning");
  // It can be picked on a change.
  await page.goto("/changes/new");
  await expect(page.getByLabel(role)).toBeVisible();
});

test("a change waits for its approver's sign-off, given from My approvals", async ({ page, browser }) => {
  await asAdmin(page);
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill("E2E P39 Open the guest network");
  await page.getByLabel("Change approver").selectOption({ label: "E2E Tech" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P39 Open the guest network" })).toBeVisible();
  const url = page.url();
  await expect(page.getByText("Submission needs a sign-off before it moves on.")).toBeVisible();
  await page.getByRole("button", { name: /^Move to / }).click();
  await expect(page.getByText(/waits for a sign-off by E2E Tech/)).toBeVisible();

  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await asTech(tech);
  await tech.goto("/approvals");
  const card = tech.locator("div").filter({ hasText: "E2E P39 Open the guest network" }).filter({ has: tech.getByRole("button", { name: "Sign off stage" }) }).last();
  await card.getByRole("button", { name: "Sign off stage" }).click();
  // Signed off, the card leaves the list.
  await expect(tech.getByText("E2E P39 Open the guest network")).toHaveCount(0);
  await ctx.close();

  await page.goto(url);
  await expect(page.getByText(/Submission signed off by E2E Tech/)).toBeVisible();
  await page.getByRole("button", { name: /^Move to / }).click();
  await expect(page.getByText("Moved to the next stage.")).toBeVisible();
});
