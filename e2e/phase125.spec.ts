// Phase 125: a project's and a milestone's time sheet can be exported as PDF: a print page with
// the same summary (global setup removes the "E2E " project).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("the time sheets open as print pages", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P125 Audit");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P125 Audit/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];

  await page.goto(`${projectUrl}?tab=time`);
  const href = await page.getByRole("link", { name: "Export as PDF" }).getAttribute("href");
  expect(href).toMatch(/^\/print\/projects\/[^/]+\/time-sheet$/);
  await page.goto(href!);
  await expect(page.getByRole("heading", { level: 1, name: "Time sheet" })).toBeVisible();
  await expect(page.getByText("E2E P125 Audit")).toBeVisible();
  await expect(page.getByRole("region", { name: "Time sheet" })).toContainText("No time logged.");
  await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
});
