import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 428: Compact and Comfort rows as two buttons on the page itself, on the Requesters list, on
// the portal's request list and on the console's Requests page. They save the same choice as Table settings' Display density.

const choice = (page: Page) => page.getByRole("group", { name: "Row spacing" });
const button = (page: Page, name: "Compact" | "Comfort") => choice(page).getByRole("button", { name, exact: true });
/** The list itself (a tools panel holds a small table of its own). */
const table = (page: Page) => page.locator("main table:not(details table)").first();
const settings = (page: Page) => page.locator('details[data-menu="table-settings"]');

/** Presses a button until it is the pressed one: a click before the page is ready reloads it. */
async function press(page: Page, name: "Compact" | "Comfort") {
  await expect(async () => {
    await button(page, name).click({ timeout: 2_000 });
    await expect(button(page, name)).toHaveAttribute("aria-pressed", "true", { timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
}

async function bothWays(page: Page, path: string) {
  await page.goto(path);
  await press(page, "Comfort");
  await expect(table(page)).not.toHaveAttribute("data-density");

  await press(page, "Compact");
  await expect(button(page, "Comfort")).toHaveAttribute("aria-pressed", "false");
  await expect(table(page)).toHaveAttribute("data-density", "compact");
  // Table settings shows the choice the button made, so saving there does not put the old one back.
  await openDetails(settings(page));
  await expect(settings(page).getByLabel("Display density")).toHaveValue("compact");

  // Kept for the person, and undone the same way.
  await page.reload();
  await expect(button(page, "Compact")).toHaveAttribute("aria-pressed", "true");
  await expect(table(page)).toHaveAttribute("data-density", "compact");
  await press(page, "Comfort");
  await expect(table(page)).not.toHaveAttribute("data-density");
}

test("the Requesters list has Compact and Comfort buttons", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await bothWays(page, "/requesters");
  // The address, here a search and a sort, stays as it was.
  await page.goto("/requesters?q=e2e&sort=email&dir=desc");
  await press(page, "Compact");
  await expect(page).toHaveURL(/q=e2e&sort=email&dir=desc/);
  await press(page, "Comfort");
  await page.goto("/admin/users?type=REQUESTER");
  await expect(button(page, "Comfort")).toHaveAttribute("aria-pressed", "true");
});

test("the console's Requests page has them in its list layout, and the rows get lower", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.setViewportSize({ width: 1366, height: 768 });
  await bothWays(page, "/requests?layout=list");
  const rows = table(page).locator("tbody tr");
  const height = () => rows.evaluateAll((all) => all.reduce((sum, r) => sum + r.getBoundingClientRect().height, 0));
  const comfort = await height();
  await press(page, "Compact");
  await expect.poll(height).toBeLessThan(comfort);
  await press(page, "Comfort");
  await expect(page).toHaveURL(/layout=list/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);

  await page.goto("/requests?layout=card");
  await expect(page.getByRole("navigation", { name: "Layout" })).toBeVisible();
  await expect(choice(page)).toHaveCount(0);
  await page.goto("/requests?layout=list");
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(choice(page)).toBeHidden();
});

test("the portal's request list has them too, but not over a phone's cards", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await bothWays(page, "/portal/requests");
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(choice(page)).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
