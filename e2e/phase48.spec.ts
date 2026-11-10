// Phase 48: the reference's release notification rules in Setup.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("the release rules list the reference's events, and Release updated picks release roles", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/notifications?module=release");
  for (const label of [
    "Release given to its requester",
    "Release given to its engineer",
    "Release given to its manager",
    "Other release role given",
    "Release role taken away",
    "Approval action on a release",
    "Request associated with a release",
    "Problem detached from a release",
    "Change associated with a release",
    "Release deployment in progress",
    "Release deployment completed",
    "Release updated",
  ]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "Release updated", exact: true }).click();
  await expect(page.getByText("Release roles to notify")).toBeVisible();
  await expect(page.getByLabel("Release engineer", { exact: true })).toBeVisible();
  await expect(page.getByLabel("QA manager", { exact: true })).toBeVisible();
});
