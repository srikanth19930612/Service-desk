// Phase 135: a release role's approval switches are kept; the role is made for the test and
// deleted afterwards.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a release role allows adding approvals but not deleting them", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/release-roles/new");
  await page.getByLabel("Role name").fill("E2E P135 Approvals lead");
  await page.getByLabel(/Allow to add or edit approvals/).check();
  await page.getByRole("button", { name: "Add role" }).click();
  await expect(page).toHaveURL(/\/admin\/release-roles$/);
  await page.getByRole("link", { name: "E2E P135 Approvals lead" }).click();
  try {
    await expect(page.getByLabel(/Allow to add or edit approvals/)).toBeChecked();
    await expect(page.getByLabel("Allow to delete approvals")).not.toBeChecked();
  } finally {
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("link", { name: "E2E P135 Approvals lead" })).toHaveCount(0);
  }
  // Change roles have no approval levels, so no such switches.
  await page.goto("/admin/change-roles/new");
  await expect(page.getByLabel("Allow to delete approvals")).toHaveCount(0);
});
