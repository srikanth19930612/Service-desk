import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 221: the reference's request views ours lacked, My groups (a view per group the person is
// in, and All my groups) and the Request type switch, in the request list's view menu.

const viewMenu = (page: Page) => page.locator('details[data-menu="views"]');

test("the request list's My groups views", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await page.goto("/requests");
  await openDetails(viewMenu(page));
  const groups = page.getByRole("navigation", { name: "My groups" });
  await expect(groups.getByRole("link", { name: "E2E Group A", exact: true })).toBeVisible();
  await expect(groups.getByRole("link", { name: "All my groups", exact: true })).toBeVisible();
  // A group the technician is not in is not offered.
  await expect(groups.getByRole("link", { name: "E2E Group B", exact: true })).toHaveCount(0);
  // All my groups lives under My groups only.
  await expect(page.getByRole("navigation", { name: "Request views" }).getByRole("link", { name: "All my groups" })).toHaveCount(1);

  // A group's view: its open requests, titled with the group's name.
  await groups.getByRole("link", { name: "E2E Group A", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Group A" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E visible to group A" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E hidden from group A" })).toHaveCount(0);
  await openDetails(viewMenu(page));
  await expect(groups.getByRole("link", { name: "E2E Group A", exact: true })).toHaveAttribute("aria-current", "page");
  // A group's view takes a star like any view.
  await expect(groups.getByRole("button", { name: "Add E2E Group A to favourites" })).toBeVisible();

  // Back to a list view leaves the group behind.
  await page.getByRole("navigation", { name: "Request views" }).getByRole("link", { name: "All requests", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All requests" })).toBeVisible();
  await expect(page).not.toHaveURL(/group=/);
});

test("the reference's other request views and the Request type switch", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests?view=all");
  await expect(page.getByRole("heading", { level: 1, name: "All requests" })).toBeVisible({ timeout: 30_000 });
  await openDetails(viewMenu(page));
  const views = page.getByRole("navigation", { name: "Request views" });
  for (const name of ["My open or unassigned", "All my requests", "My overdue requests", "My requests due today", "My requests on hold", "My completed requests", "Pending requests shared with me", "Canceled requests"]) {
    await expect(views.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await views.getByRole("link", { name: "Canceled requests", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Canceled requests" })).toBeVisible();
  await expect(page).toHaveURL(/view=canceled/);

  // Request type: Service requests, kept with the view; Both takes it off.
  await openDetails(viewMenu(page));
  const kind = page.getByRole("navigation", { name: "Request type" });
  await expect(kind.getByRole("link", { name: "Both" })).toHaveAttribute("aria-current", "page");
  await kind.getByRole("link", { name: "Service requests" }).click();
  await expect(page).toHaveURL(/kind=SERVICE_REQUEST/);
  await expect(page).toHaveURL(/view=canceled/);
  await openDetails(viewMenu(page));
  await expect(kind.getByRole("link", { name: "Service requests" })).toHaveAttribute("aria-current", "page");
  await kind.getByRole("link", { name: "Both" }).click();
  await expect(page).not.toHaveURL(/kind=/);
  await expect(page.getByRole("heading", { level: 1, name: "Canceled requests" })).toBeVisible();
});
