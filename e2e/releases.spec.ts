import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openMenuItem, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("a release started from a change moves through its stages", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill("E2E Upgrade the payroll database");
  await page.getByLabel("Change type").selectOption({ label: "Minor" });
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Upgrade the payroll database" })).toBeVisible();
  const changeUrl = page.url();

  await page.goto(`${changeUrl}?tab=links`);
  await page.getByRole("link", { name: "Start a release with this change" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("E2E Upgrade the payroll database");
  await page.getByLabel("Title").fill("E2E Payroll spring release");
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Payroll spring release" })).toBeVisible();
  const releaseUrl = page.url();
  await expect(page.locator("ol[aria-label=Stages] li")).toHaveCount(9);

  await page.getByRole("button", { name: "Move to Planning" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Planning");
  await page.getByLabel("Status in Planning").selectOption({ label: "Plan approved" });
  await page.getByRole("button", { name: "Update status" }).click();
  await expect(page.getByText("Plan approved").first()).toBeVisible();
  await expect(page.getByLabel("Status in Planning").locator("option:checked")).toHaveText("Plan approved");
  await openMenuItem(page, "send-back");
  await page.getByLabel("Send back to").selectOption("submission");
  await page.getByLabel("Reason", { exact: true }).fill("Add the reporting fix.");
  await page.getByRole("button", { name: "Send back" }).click();
  await expect(page.locator("[aria-current=step]")).toHaveText("Submission");

  await page.goto(`${releaseUrl}?tab=changes`);
  await expect(page.getByRole("cell", { name: "E2E Upgrade the payroll database" })).toBeVisible();
  await page.goto(`${releaseUrl}?tab=history`);
  await expect(page.getByText("Sent back")).toBeVisible();
  await expect(page.getByText("Change linked")).toBeVisible();

  await page.goto(`${changeUrl}?tab=links`);
  await expect(page.getByRole("link", { name: /E2E Payroll spring release/ })).toBeVisible();
});

test("release lists and admin pages render", async ({ page }) => {
  await asAdmin(page);
  for (const path of ["/releases", "/releases?view=closed", "/admin/release-statuses", "/admin/lookups/release-closure-codes"]) {
    expect((await page.goto(path))?.status(), path).toBe(200);
  }
  await page.goto("/admin/release-statuses");
  await expect(page.getByText("Deployment failed")).toBeVisible();
});
