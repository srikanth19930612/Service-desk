// Phase 127: a project that started a release is linked from the release's Projects section by
// its number, counted in the release's panel, and listed on the project's Associations tab.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a release lists the project that started it, and the project shows the release", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P127 Rollout");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P127 Rollout/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];
  const ref = (await page.locator(".text-sd-ref").first().textContent())!.trim();
  expect(ref).toMatch(/\d+$/);

  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P127 Release");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P127 Release" })).toBeVisible();
  const releaseUrl = page.url().split("?")[0];

  await page.goto(`${releaseUrl}?tab=projects`);
  await page.getByLabel("Project number").fill(ref);
  await page.getByRole("button", { name: "Link project" }).click();
  await expect(page.getByText("Project linked.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "E2E P127 Rollout" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Projects that started the release/ })).toContainText("1");
  // Milestones come from the linked projects; this one has none yet.
  await page.goto(`${releaseUrl}?tab=milestones`);
  await expect(page.getByText("No milestones linked.")).toBeVisible();

  await page.goto(`${projectUrl}?tab=associations`);
  await expect(page.getByRole("row").filter({ hasText: "E2E P127 Release" })).toContainText("This project");
});
