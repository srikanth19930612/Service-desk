// The console's Requesters tab: in the main row for people who may manage users, opening the
// requesters list in the console's own frame, with search and a way back from a person's page.
// Technicians without that right see no tab and cannot open the page.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("Requesters is a main tab for those who manage users, and its list leads to a person and back", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const rail = page.getByRole("navigation", { name: "Modules" });
  const tab = rail.getByRole("link", { name: "Requesters", exact: true });
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(page).toHaveURL(/\/requesters$/);
  await expect(page.getByRole("heading", { level: 1, name: "Requesters" })).toBeVisible();
  await expect(rail.getByRole("link", { name: "Requesters", exact: true })).toHaveAttribute("aria-current", "page");
  // The console's frame, not Setup's tree of settings.
  await expect(page.getByLabel("Search in Setup")).toHaveCount(0);

  await page.getByLabel("Search users").fill("E2E Requester");
  await page.getByLabel("Search users").press("Enter");
  await expect(page).toHaveURL(/\/requesters\?q=E2E\+Requester$/);
  await page.getByRole("link", { name: "E2E Requester", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/users\/[^/?]+\?from=requesters$/);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Requester" })).toBeVisible();
  // Back to the tab it came from, not to Setup.
  await page.locator('main a[href="/requesters"]').first().click();
  await expect(page).toHaveURL(/\/requesters$/);
});

test("Requests cannot be moved under More, by a person or for the organisation", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  for (const path of ["/account", "/admin/appearance"]) {
    await page.goto(path);
    await expect(page.getByLabel("Reports under More")).toBeVisible();
    await expect(page.getByLabel("Requests under More")).toHaveCount(0);
    await expect(page.getByLabel("Home under More")).toHaveCount(0);
    await expect(page.getByText(/Home and Requests always stay in view/)).toBeVisible();
  }
});

test("technicians who cannot manage users see no Requesters tab and cannot open it", async ({ page }) => {
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  const rail = page.getByRole("navigation", { name: "Modules" });
  // "Requests" may carry a count of their open requests ("Requests, 3 open").
  await expect(rail.getByRole("link", { name: /^Requests\b/ })).toBeVisible();
  await expect(rail.getByRole("link", { name: "Requesters", exact: true })).toHaveCount(0);
  await page.goto("/requesters");
  await expect(page).toHaveURL(/\/forbidden/);
});
