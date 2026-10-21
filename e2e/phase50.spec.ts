// Phase 50: the reference's solution notification rules, with the "days before" box and topic owners.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("the solution rules list the reference's events, and the review rule has a days box", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications?module=solution");
  for (const label of [
    "Solution approved or sent back",
    "Solution approved, to its other writers",
    "Solution created or edited",
    "Comment added or edited on a solution",
    "Comment on your solution",
    "Solution review coming up",
    "Solution about to expire",
    "Solution due for review",
    "Solution expired",
  ]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "Solution review coming up", exact: true }).click();
  await expect(page.getByText("Technicians to notify")).toBeVisible();
  const days = page.getByLabel("Notify solution review before (days)");
  await days.fill("400");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Enter a whole number of days from 0 to 365.")).toBeVisible();
  await days.fill("5");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Template saved.")).toBeVisible();
  await page.reload();
  await expect(days).toHaveValue("5");
  // Leave the rule as it was.
  await days.fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Template saved.")).toBeVisible();
});

test("a solution topic has an owner, the person who adds it unless they pick someone else", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/solutions/topics");
  await page.getByLabel("Name").fill("E2E P50 Printers");
  await page.getByRole("button", { name: "Add topic" }).click();
  await expect(page.getByText("Topic added.")).toBeVisible();
  const owner = page.getByLabel("Owner of E2E P50 Printers");
  await expect(owner.locator("option:checked")).toHaveText("E2E Admin");
  await owner.selectOption({ label: "— No owner —" });
  await page.locator("form").filter({ has: owner }).getByRole("button", { name: "Set owner" }).click();
  await expect(page.getByText("Owner of E2E P50 Printers saved.")).toBeVisible();
});
