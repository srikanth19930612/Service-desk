// Phase 133: a release role's "Filter users based on criteria" is kept on the role page. The
// role is made for the test and deleted afterwards.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a release role keeps its user criteria", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/release-roles/new");
  await page.getByLabel("Role name").fill("E2E P133 VIP liaison");
  await page.getByLabel("Filter users based on criteria").check();
  await page.getByLabel("VIP users only").check();
  await page.getByRole("button", { name: "Add role" }).click();
  await expect(page).toHaveURL(/\/admin\/release-roles$/);
  await page.getByRole("link", { name: "E2E P133 VIP liaison" }).click();
  try {
    await expect(page.getByLabel("Filter users based on criteria")).toBeChecked();
    await expect(page.getByLabel("VIP users only")).toBeChecked();
    // Unticked, the criteria go.
    await page.getByLabel("Filter users based on criteria").uncheck();
    await page.getByRole("button", { name: "Save role" }).click();
    await expect(page).toHaveURL(/\/admin\/release-roles$/);
    await page.getByRole("link", { name: "E2E P133 VIP liaison" }).click();
    await expect(page.getByLabel("Filter users based on criteria")).not.toBeChecked();
    await expect(page.getByLabel("VIP users only")).not.toBeChecked();
  } finally {
    await page.goto("/admin/release-roles");
    await page.getByRole("link", { name: "E2E P133 VIP liaison" }).click();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("link", { name: "E2E P133 VIP liaison" })).toHaveCount(0);
  }
});
