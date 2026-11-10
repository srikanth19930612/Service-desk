import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("organization roles, project types and announcement templates", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/org-roles/new");
  await page.getByLabel("Name").fill("E2E Site Lead");
  await page.getByLabel("Level").selectOption("SITE");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Site Lead" })).toBeVisible();
  await page.getByLabel("Head Office").selectOption({ label: "E2E Tech (e2e-tech@e2e.test)" });
  await page.getByRole("button", { name: "Save holders" }).click();
  await expect(page.getByText("Holders saved.")).toBeVisible();

  await page.goto("/admin/templates/new");
  await page.getByRole("button", { name: "+ Add approval stage" }).click();
  await expect(page.getByLabel("Stage 1 approvers").locator("option", { hasText: "Role: E2E Site Lead" })).toHaveCount(1);

  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E Typed project");
  await page.getByLabel("Type", { exact: true }).selectOption({ label: "Rollout" });
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Typed project" })).toBeVisible();
  await expect(page.getByText("Rollout", { exact: true })).toBeVisible();

  await page.goto("/admin/lookups/announcement-templates");
  await expect(page.getByRole("heading", { level: 1, name: "Announcement templates" })).toBeVisible();
  await page.goto("/admin/itsm-settings");
  await expect(page.getByLabel("A change needs a closure code before it is completed")).toBeVisible();
});
