import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";
import { E2E_ADMIN_EMAIL } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await expect(page.getByRole("link", { name: "Admin", exact: true })).toBeVisible();
});

const PAGES = [
  ["/admin", "Admin"],
  ["/admin/lookups/regions", "Regions"],
  ["/admin/lookups/release-types", "Release types"],
  ["/admin/sites", "Sites"],
  ["/admin/departments", "Departments"],
  ["/admin/operational-hours", "Operational hours"],
  ["/admin/holidays", "Holiday groups"],
  ["/admin/users?type=TECHNICIAN", "Technicians"],
  ["/admin/users?type=REQUESTER", "Requesters"],
  ["/admin/roles", "Roles"],
  ["/admin/technician-groups", "Technician groups"],
  ["/admin/user-groups", "User groups"],
  ["/admin/audit-log", "Audit log"],
] as const;

for (const [path, heading] of PAGES) {
  test(`admin page ${path} renders`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  });
}

test("create, edit and delete a site", async ({ page }) => {
  await page.goto("/admin/sites/new");
  await page.getByLabel("Name").fill("E2E Branch");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/sites$/);
  await page.getByRole("link", { name: "E2E Branch" }).click();
  await page.getByLabel("Name").fill("E2E Branch Renamed");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Branch Renamed" })).toBeVisible();

  await page.getByRole("link", { name: "E2E Branch Renamed" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/admin\/sites$/);
  await expect(page.getByRole("link", { name: "E2E Branch Renamed" })).toHaveCount(0);
});

test("validation errors are shown inline", async ({ page }) => {
  await page.goto("/admin/sites/new");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Required.")).toBeVisible();
});

test("system roles are read-only", async ({ page }) => {
  await page.goto("/admin/roles");
  await page.getByRole("link", { name: "Administrator", exact: true }).click();
  await expect(page.getByText(/System role: shown read-only/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
});
