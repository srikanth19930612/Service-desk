import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 219: the request list's view menu gets the favourites and Search Views of Phase 218, as the
// reference's request list has them; favourites move up and down (the reference drags them), and
// the section says when it is empty.

const viewMenu = (page: Page) => page.locator('details[data-menu="views"]');

/** Waits for the list to come back after a menu form, opening the menu again if it closed. */
async function inMenu(page: Page, check: () => Promise<void>) {
  await expect(async () => {
    await openDetails(viewMenu(page));
    await check();
  }).toPass({ timeout: 30_000 });
}

test("favourites and the view search on the request list", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const name = `E2E P219 ${run} mine`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests?view=open");
  await expect(page.getByRole("heading", { level: 1, name: "Open requests" })).toBeVisible({ timeout: 30_000 });
  const views = page.getByRole("navigation", { name: "Request views" });
  const favourites = page.getByRole("navigation", { name: "Favourite views" });
  const favLinks: Locator = favourites.getByRole("link");

  // The section is there before anything is starred, and says so.
  await openDetails(viewMenu(page));
  await expect(favourites).toContainText("No favourites yet");

  // Search views.
  const search = views.getByRole("searchbox", { name: "Search views" });
  await search.fill("TODAY");
  await expect(views.getByRole("link", { name: "Due today", exact: true })).toBeVisible();
  await expect(views.getByRole("link", { name: "Created today", exact: true })).toBeVisible();
  await expect(views.getByRole("link", { name: "Overdue", exact: true })).toBeHidden();
  await search.fill("");
  await expect(views.getByRole("link", { name: "Overdue", exact: true })).toBeVisible();

  // Two stars, in the order starred; then Due today moves up.
  await views.getByRole("button", { name: "Add Overdue to favourites" }).click();
  await inMenu(page, () => expect(favLinks).toHaveText(["Overdue"], { timeout: 2_000 }));
  await views.getByRole("button", { name: "Add Due today to favourites" }).click();
  await inMenu(page, () => expect(favLinks).toHaveText(["Overdue", "Due today"], { timeout: 2_000 }));
  await expect(favourites.getByRole("button", { name: "Move Overdue up" })).toHaveCount(0);
  await expect(favourites.getByRole("button", { name: "Move Due today down" })).toHaveCount(0);
  await favourites.getByRole("button", { name: "Move Due today up" }).click();
  await inMenu(page, () => expect(favLinks).toHaveText(["Due today", "Overdue"], { timeout: 2_000 }));

  // A saved view takes a star too, after the others.
  await page.getByText("Save this view", { exact: true }).click();
  await page.getByLabel("View name").fill(name);
  await page.getByRole("button", { name: "Save view" }).click();
  await inMenu(page, () => expect(page.getByRole("navigation", { name: "My views" }).getByRole("link", { name, exact: true })).toBeVisible({ timeout: 2_000 }));
  await page.getByRole("navigation", { name: "My views" }).getByRole("button", { name: `Add ${name} to favourites` }).click();
  await inMenu(page, () => expect(favLinks).toHaveText(["Due today", "Overdue", name], { timeout: 2_000 }));

  // A favourite opens its view.
  await favourites.getByRole("link", { name: "Due today", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Due today" })).toBeVisible();

  // Removing the saved view takes its star with it.
  await openDetails(viewMenu(page));
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: `Remove view ${name}` }).click();
  await inMenu(page, () => expect(favLinks).toHaveText(["Due today", "Overdue"], { timeout: 2_000 }));

  // Both stars off: the section is empty again.
  await favourites.getByRole("button", { name: "Remove Due today from favourites" }).click();
  await inMenu(page, () => expect(favLinks).toHaveText(["Overdue"], { timeout: 2_000 }));
  await favourites.getByRole("button", { name: "Remove Overdue from favourites" }).click();
  await inMenu(page, () => expect(favourites).toContainText("No favourites yet", { timeout: 2_000 }));
});
